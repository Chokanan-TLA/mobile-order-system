import { useEffect, useState } from 'react';

// Menu photos are usually links to other websites. Many of those block images
// shown on another site when the browser sends a Referer, so we never send one.
// If the image still fails, show the placeholder instead of a broken icon.
export default function MenuImage({ src, name = '', className = '', placeholder = true }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return placeholder ? <div className={`img-ph ${className}`}>{name.slice(0, 1)}</div> : null;
  }
  return (
    <img
      className={className}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
