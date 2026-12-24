import { useState } from 'react';

// Menu photos are usually links to other websites. Many of those block images
// shown on another site when the browser sends a Referer, so we never send one.
// Without a photo, or when it fails, there is a drawing in its place.
export default function MenuImage({ src, className = 'menu-img', placeholder = true }) {
  const [failedSrc, setFailedSrc] = useState(null);
  if (!src || src === failedSrc) return placeholder ? <Bowl className={className} /> : null;
  return (
    <img
      className={className}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
    />
  );
}

// A bowl of hot food in the colours of the app.
function Bowl({ className }) {
  return (
    <svg className={`img-ph ${className}`} viewBox="0 0 84 84" aria-hidden="true">
      <g fill="none" stroke="#eab08c" strokeWidth="3" strokeLinecap="round">
        <path d="M32 33c-4-5 4-7 0-12M42 33c-4-5 4-7 0-12M52 33c-4-5 4-7 0-12" />
      </g>
      <path fill="#f3bf9f" d="M19 43h46c0 10-6 18-14 21v3H33v-3c-8-3-14-11-14-21Z" />
      <rect fill="#c2410c" x="15" y="39" width="54" height="6" rx="3" />
    </svg>
  );
}
