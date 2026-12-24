// Reading and shrinking pictures in the browser before they are uploaded.
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปนี้ไม่ได้ ลองใช้ไฟล์ .jpg หรือ .png')); };
    img.src = url;
  });
}

// The picture on a canvas whose longer side is at most `maxSide` pixels. What is
// transparent becomes white, unless `background` is null.
export function drawScaled(img, maxSide, background = '#fff') {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

// A photo from a phone is 3 to 10 MB. On the menu it is shown small, so 1000px
// as JPEG (usually 100 to 300 KB) is plenty. Returns a data: URL.
export async function shrinkPhoto(file) {
  const { canvas } = drawScaled(await loadImage(file), 1000);
  return canvas.toDataURL('image/jpeg', 0.82);
}

// The shop's logo, small enough for the top of the customer's page.
export async function shrinkLogo(file) {
  return drawScaled(await loadImage(file), 256, null).canvas.toDataURL('image/png');
}
