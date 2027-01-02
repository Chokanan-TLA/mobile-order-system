import { useEffect, useRef, useState } from 'react';
import { baht } from '../../api.js';
import Icon from '../../components/Icon.jsx';
import MenuImage from '../../components/MenuImage.jsx';
import { currentCategory } from './currentCategory.js';

const smoothly = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

function byCategory({ categories, items }) {
  const groups = categories.map((c) => ({ id: String(c.id), name: c.name, items: items.filter((i) => i.category_id === c.id) }));
  const rest = items.filter((i) => !categories.some((c) => c.id === i.category_id));
  return [...groups, { id: 'other', name: 'อื่นๆ', items: rest }].filter((g) => g.items.length);
}

// The menu by category. The bar with the categories stays in view and marks the
// one the customer is looking at.
export default function MenuList({ menu, onPick }) {
  const groups = byCategory(menu);
  const [current, setCurrent] = useState(groups[0]?.id);
  const barRef = useRef(null);
  const listRef = useRef(null);
  const going = useRef(null); // a timer that runs while the page still scrolls to a tapped category

  const keepGoing = () => {
    clearTimeout(going.current);
    going.current = setTimeout(() => { going.current = null; }, 200);
  };
  const goTo = (id) => {
    setCurrent(id);
    keepGoing();
    listRef.current.querySelector(`[data-category="${id}"]`).scrollIntoView({ behavior: smoothly(), block: 'start' });
  };

  useEffect(() => {
    const follow = () => {
      if (going.current) return keepGoing();
      const sections = [...listRef.current.children];
      const line = barRef.current.getBoundingClientRect().bottom + 24;
      const toGo = sections.map((s) => s.getBoundingClientRect().top - line);
      const left = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      return setCurrent(sections[currentCategory(toGo, Math.max(0, left))]?.dataset.category);
    };
    const stop = () => { going.current = clearTimeout(going.current) ?? null; }; // the customer scrolls on by hand
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchmove', stop, { passive: true });
    return () => {
      stop();
      window.removeEventListener('scroll', follow);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchmove', stop);
    };
  }, []);

  // Keeps the marked category in the middle of the bar when it scrolls sideways.
  useEffect(() => {
    const bar = barRef.current;
    const button = bar.querySelector('[aria-current]');
    if (button) bar.scrollTo({ left: button.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2, behavior: smoothly() });
  }, [current]);

  return (
    <>
      <nav ref={barRef} className="chips cat-tabs" aria-label="หมวดหมู่">
        {groups.map((g) => <button key={g.id} aria-current={g.id === current || undefined} onClick={() => goTo(g.id)}>{g.name}</button>)}
      </nav>
      <main ref={listRef} className="menu-list">
        {groups.map((g) => (
          <section key={g.id} data-category={g.id}>
            <h2>{g.name}</h2>
            <div className="menu-grid">
              {g.items.map((item) => (
                <button key={item.id} className={`card menu-card ${item.available ? '' : 'soldout'}`} disabled={!item.available} onClick={() => onPick(item)}>
                  <MenuImage src={item.image_url} />
                  <span className="menu-info">
                    <span className="menu-name">{item.name}</span>
                    {item.description && <span className="muted small clamp">{item.description}</span>}
                    <span className="menu-price">
                      {item.available ? baht(item.price) : 'หมดชั่วคราว'}
                      {item.available && item.left > 0 && <span className="menu-left">เหลือ {item.left}</span>}
                    </span>
                  </span>
                  {item.available && <span className="add-btn"><Icon name="plus" /></span>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </main>
    </>
  );
}
