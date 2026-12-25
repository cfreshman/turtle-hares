function draw(ctx,W,H,random){
  ctx.fillStyle="#000000";ctx.fillRect(0,0,W,H);
  var pal=["#FF5A2D","#2ED6A6","#FFD23B","#7A3FFF","#FF8AD1","#00D1FF","#E8FF47"];
  var acc=["#FFFFFF","#000000","#FFD23B","#00D1FF","#FF5A2D","#E8FF47"];
  function creature(x,y,s,a,col,ac,style){
    ctx.save();ctx.translate(x,y);ctx.rotate(a);
    ctx.fillStyle=col;
    ctx.beginPath();ctx.moveTo(1.85*s,0);ctx.lineTo(1.25*s,-0.58*s);ctx.lineTo(-1.15*s,-0.58*s);ctx.lineTo(-1.75*s,0);ctx.lineTo(-1.15*s,0.58*s);ctx.lineTo(1.25*s,0.58*s);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(-1.7*s,0);ctx.lineTo(-2.45*s,-0.62*s);ctx.lineTo(-2.2*s,0);ctx.lineTo(-2.45*s,0.62*s);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(0.3*s,-0.58*s);ctx.lineTo(0.95*s,-1.25*s);ctx.lineTo(1.15*s,-0.58*s);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(-0.9*s,0.58*s);ctx.lineTo(-0.35*s,1.35*s);ctx.lineTo(0.35*s,0.58*s);ctx.closePath();ctx.fill();
    ctx.fillStyle=ac;
    var y0=-0.58*s;
    if(style==0){
      var hs=[0.55,0.85,0.6];for(var k=0;k<3;k++){var hx=-1.05*s+k*0.85*s;ctx.fillRect(hx,y0-hs[k]*s,0.52*s,hs[k]*s);ctx.fillRect(hx-0.08*s,y0-hs[k]*s-0.18*s,0.68*s,0.18*s);}
    }else if(style==1){
      ctx.fillRect(-1.25*s,y0-0.95*s,2.5*s,0.28*s);
      for(var k=0;k<4;k++){ctx.fillRect(-1.15*s+k*0.65*s,y0-0.95*s,0.16*s,0.95*s);}
      ctx.beginPath();for(var k=0;k<4;k++){ctx.moveTo(-1.1*s+k*0.6*s,y0-0.95*s);ctx.lineTo(-0.8*s+k*0.6*s,y0-0.45*s);ctx.lineTo(-0.5*s+k*0.6*s,y0-0.95*s);ctx.closePath();}ctx.fill();
    }else if(style==2){
      ctx.beginPath();ctx.arc(0.1*s,y0,0.65*s,Math.PI,0);ctx.closePath();ctx.fill();
      ctx.fillRect(0.85*s,y0-1.1*s,0.28*s,1.1*s);ctx.fillRect(0.75*s,y0-1.35*s,0.48*s,0.25*s);
      ctx.fillRect(-1.0*s,y0-0.7*s,0.35*s,0.7*s);
      ctx.beginPath();ctx.moveTo(0.15*s,y0-1.35*s);ctx.lineTo(0.45*s,y0-1.65*s);ctx.lineTo(0.75*s,y0-1.35*s);ctx.closePath();ctx.fill();
    }else if(style==3){
      for(var k=0;k<4;k++){ctx.beginPath();var ax=-1.1*s+k*0.55*s;ctx.moveTo(ax,y0);ctx.lineTo(ax,y0-0.55*s);ctx.arc(ax+0.22*s,y0-0.55*s,0.22*s,Math.PI,0);ctx.lineTo(ax+0.44*s,y0);ctx.closePath();ctx.fill();}
      ctx.fillRect(-1.25*s,y0-0.85*s,2.3*s,0.12*s);
    }else{
      var ws=[1.25,0.95,0.65,0.4];for(var k=0;k<4;k++){ctx.fillRect(-0.85*s+k*0.55*s,y0-ws[k]*s,0.5*s,ws[k]*s);}
      ctx.beginPath();ctx.moveTo(1.55*s,y0-0.5*s);ctx.lineTo(1.95*s,y0-1.15*s);ctx.lineTo(2.2*s,y0-0.5*s);ctx.closePath();ctx.fill();
    }
    ctx.fillStyle="#000000";
    for(var k=0;k<5;k++){ctx.fillRect(-0.9*s+k*0.42*s,-0.18*s,0.18*s,0.18*s);}
    ctx.fillStyle="#FFFFFF";ctx.beginPath();ctx.arc(1.45*s,0,0.14*s,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#000000";ctx.beginPath();ctx.arc(1.5*s,0,0.07*s,0,Math.PI*2);ctx.fill();
    ctx.restore();
  }
  var n=19;
  for(var i=0;i<n;i++){
    var t=i/(n-1);
    var x=W*(0.07+0.86*t);
    var y=H*(0.58-0.30*t)+ (random()-0.5)*H*0.07;
    var s=34+ (1-Math.abs(t-0.45))*22 + random()*10;
    if(i==0)s=58;if(i==n-1)s=30;
    creature(x,y,s,(-0.22+random()*0.35)*(1-t*0.4),pal[i%pal.length],acc[i%acc.length],i%5);
  }
  creature(W*0.18,H*0.78,66,-0.10,"#FFD23B","#000000",1);
  creature(W*0.82,H*0.82,52,0.12,"#00D1FF","#FF5A2D",2);
  creature(W*0.52,H*0.16,28,-0.05,"#E8FF47","#7A3FFF",4);
  for(var j=0;j<18;j++){
    var fx=W*random(),fy=H*random();
    if(fx<W*0.12||fx>W*0.9)continue;
    ctx.fillStyle=pal[Math.floor(random()*pal.length)];
    if(random()>0.5){ctx.fillRect(fx-7,fy-7,14,14);}else{ctx.beginPath();ctx.arc(fx,fy,9+random()*7,0,Math.PI*2);ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=3;ctx.stroke();}
  }
}
