// Only the opacity is taken from segmentation. Never synthesize or tile jewelry.
export function maskBounds(alpha: Uint8ClampedArray, w: number, h: number) {
  let l=w, t=h, r=-1, b=-1, clear=0, solid=0;
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const a=alpha[4*(y*w+x)+3];
    if (a<16) clear++;
    if (a>=128) solid++;
    if (a<8) continue;
    l=Math.min(l,x); r=Math.max(r,x); t=Math.min(t,y); b=Math.max(b,y);
  }
  if (!solid || !clear) throw Error('mask');
  const pad=Math.max(4,Math.ceil(Math.max(r-l,b-t)*.06));
  const x=Math.max(0,l-pad), y=Math.max(0,t-pad);
  return {x,y,width:Math.min(w,r+1+pad)-x,height:Math.min(h,b+1+pad)-y,
    edge:l===0 || t===0 || r===w-1 || b===h-1};
}

export async function prepareBraceletPhoto(source: Blob, segmented: Blob) {
  const mask=await createImageBitmap(segmented);
  try {
    const photo=await createImageBitmap(source);
    try {
      const mw=mask.width, mh=mask.height;
      const sx=photo.width/mw, sy=photo.height/mh;
      if (Math.abs(sx/sy-1)>.01) throw Error('aspect');
      const canvas=document.createElement('canvas');
      canvas.width=mw; canvas.height=mh;
      const ctx=canvas.getContext('2d')!;
      ctx.drawImage(mask,0,0);
      const box=maskBounds(ctx.getImageData(0,0,mw,mh).data,mw,mh);
      const x=Math.floor(box.x*sx), y=Math.floor(box.y*sy);
      const w=Math.min(photo.width,Math.ceil((box.x+box.width)*sx))-x;
      const h=Math.min(photo.height,Math.ceil((box.y+box.height)*sy))-y;
      const scale=Math.min(1,2048/Math.max(w,h));
      const width=canvas.width=Math.max(1,Math.round(w*scale));
      const height=canvas.height=Math.max(1,Math.round(h*scale));
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(photo,x,y,w,h,0,0,width,height);
      const original=canvas.toDataURL('image/png');
      ctx.globalCompositeOperation='destination-in';
      ctx.drawImage(mask,x/sx,y/sy,w/sx,h/sy,0,0,width,height);
      return {original, png:canvas.toDataURL('image/png'),width,height,edge:box.edge};
    } finally { photo.close(); }
  } finally { mask.close(); }
}
