import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import qrcode from '../assets/qr-code.js';
const require=createRequire(import.meta.url);
const jsQR=require('../assets/jsQR-1.4.js');
const file=readFileSync(new URL('../assets/wifi.js',import.meta.url),'utf8');
const src=file.slice(file.indexOf('function pairingCorners'),file.indexOf('const pairStages'));
const corners=vm.runInNewContext(src+'\npairingCorners');
test('detected QR uses its four actual corner coordinates, not a static camera frame',()=>{
  const qr=qrcode(0,'M');
  const payload='B1Q:fixture-only';
  qr.addData(payload);qr.make();
  const n=qr.getModuleCount(), size=(n+8)*5;
  const pixels=new Uint8ClampedArray(size*size*4).fill(255);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const c=Math.floor(x/5)-4,r=Math.floor(y/5)-4;
    if(r<0||c<0||r>=n||c>=n||!qr.isDark(r,c))continue;
    const i=(y*size+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=0;
  }
  const result=jsQR(pixels,size,size,{inversionAttempts:'dontInvert'});
  assert.equal(result.data,payload);
  const points=corners(result.location,size,size).split(' ');
  assert.equal(new Set(points).size,4);
  assert.ok(points.every(point=>point.split(',').every(d=>Number(d)>0&&Number(d)<size)));
  assert.equal(corners({},size,size),'');
});
