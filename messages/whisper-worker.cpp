// Trusted local adapter to the official whisper.cpp DLL. PCM in, progress and UTF-8 out.
// No network server, user-supplied arguments, audio filenames or project code.
#define NOMINMAX
#include <windows.h>
#include <io.h>
#include <fcntl.h>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <vector>
#include <string>
#include "whisper.h"
static void progress(struct whisper_context *, struct whisper_state *, int value, void *) {
    if (value >= 0 && value <= 100) {std::printf("P %d\n",value);std::fflush(stdout);}
}
static bool readAll(void *target,size_t length){
    auto p=static_cast<unsigned char*>(target);
    while(length){size_t n=fread(p,1,length,stdin);if(!n)return false;length-=n;p+=n;}
    return true;
}
int main(int argc,char **argv){
    if(argc!=4)return 1;
    _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE lib=LoadLibraryW(L"whisper.dll");
    if(!lib)return 2;
    HMODULE gg=LoadLibraryW(L"ggml.dll");
    if(!gg)return 7;
    auto load=reinterpret_cast<decltype(&ggml_backend_load_all_from_path)>(GetProcAddress(gg,"ggml_backend_load_all_from_path"));
    if(!load)return 8;
    char own[MAX_PATH];
    if(!GetModuleFileNameA(NULL,own,MAX_PATH))return 9;
    auto slash=strrchr(own,'\\');if(!slash)return 9;*slash='\0';
    load(own);
    if(!std::strcmp(argv[2],"cuda")){
        auto gpu=reinterpret_cast<decltype(&ggml_backend_dev_by_type)>(GetProcAddress(gg,"ggml_backend_dev_by_type"));
        if(!gpu||!gpu(GGML_BACKEND_DEVICE_TYPE_GPU))return 10;
    }
#define SYM(n) auto api_##n=reinterpret_cast<decltype(&n)>(GetProcAddress(lib,#n)); if(!api_##n)return 3
    SYM(whisper_context_default_params);
    SYM(whisper_init_from_file_with_params);
    SYM(whisper_full_default_params);
    SYM(whisper_full);
    SYM(whisper_full_n_segments);
    SYM(whisper_full_get_segment_text);
    SYM(whisper_free);
    auto cp=api_whisper_context_default_params();
    cp.use_gpu=std::strcmp(argv[2],"cuda")==0;
    cp.flash_attn=true;
    auto ctx=api_whisper_init_from_file_with_params(argv[1],cp);
    if(!ctx)return 4;
    std::printf("READY\n");std::fflush(stdout);
    uint32_t size;
    while(readAll(&size,4)){
        if(size==0)break;
        if(size>19200000||size<6400||size%2)return 5;
        std::vector<int16_t> pcm(size/2);
        if(!readAll(pcm.data(),size))return 6;
        std::vector<float> samples(pcm.size()<16000?16000:pcm.size(),0);
        for(size_t i=0;i<pcm.size();++i)samples[i]=pcm[i]/32768.f;
        const bool greedy=std::strcmp(argv[3],"greedy")==0;
        auto params=api_whisper_full_default_params(greedy?WHISPER_SAMPLING_GREEDY:WHISPER_SAMPLING_BEAM_SEARCH);
        params.language="en";params.translate=false;params.no_context=true;params.n_threads=4;
        params.print_progress=false;params.print_realtime=false;params.print_timestamps=false;params.print_special=false;
        params.greedy.best_of=1;params.beam_search.beam_size=3;params.temperature_inc=0;
        params.progress_callback=progress;
        if(api_whisper_full(ctx,params,samples.data(),(int)samples.size())!=0){
            puts("ERROR");fflush(stdout);continue;
        }
        std::string text;
        for(int i=0;i<api_whisper_full_n_segments(ctx);++i){
            auto s=api_whisper_full_get_segment_text(ctx,i);if(s)text+=s;
        }
        std::printf("TEXT ");
        for(unsigned char c:text)std::printf("%02x",c);
        std::printf("\n");std::fflush(stdout);
        SecureZeroMemory(samples.data(),samples.size()*sizeof(float));
        SecureZeroMemory(pcm.data(),size);
        if(!text.empty())SecureZeroMemory(text.data(),text.size());
    }
    api_whisper_free(ctx);return 0;
}
