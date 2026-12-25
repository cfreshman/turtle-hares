import importlib.util,pathlib,tempfile,os
repo=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('profiles',repo/'RainHost/webcast_profile.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
# Test lifecycle with isolated profile root and synthetic owner/process state;
# no real user profile, browser, network, or process is manipulated.
with tempfile.TemporaryDirectory() as folder:
    base=pathlib.Path(folder).resolve()
    p.profile_root=lambda:base
    p.process_identity=lambda pid:'123' if pid==os.getpid() else None
    active=base/'webcast-browser-live';active.mkdir();(active/p.MARKER).write_text(str(os.getpid())+' 123\n')
    old=base/'webcast-browser-old';old.mkdir();(old/p.MARKER).write_text('100000001 456\n')
    chrome=base/'webcast-browser-chrome';chrome.mkdir();(chrome/p.MARKER).write_text('100000002 789\n')
    unmarked=base/'webcast-browser-unmarked';unmarked.mkdir()
    unrelated=base/'unrelated';unrelated.mkdir();(unrelated/p.MARKER).write_text('100000003 111\n')
    p.browser_references=lambda path:path==chrome
    profile=p.temporary_webcast_profile()
    assert not old.exists()
    assert active.exists() and chrome.exists() and unmarked.exists() and unrelated.exists()
    path=pathlib.Path(profile.name);assert path.parent==base and (path/p.MARKER).exists()
    profile.cleanup();assert not path.exists()
print('PASS disk profile lifecycle, orphaned marked profile reclaimed, active/live Chrome/unmarked/unrelated untouched, normal cleanup')
