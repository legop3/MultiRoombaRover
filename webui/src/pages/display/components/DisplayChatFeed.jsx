import { useLayoutEffect, useRef, useState } from 'react';
import ChatPanel from '../../../features/chat/ChatPanel/index.jsx';

export default function DisplayChatFeed() {
  const panelRef = useRef(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    // Keep roughly 350 unscaled pixels for messages before enlarging chat.
    // Short panels also need enough vertical room for several lines.
    const measure = () => setScale(1.1 * Math.max(1, Math.min(4, panel.clientWidth / 350, panel.clientHeight / 160)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={panelRef} className="h-full min-h-0 overflow-hidden border-t border-slate-800 bg-black">
      <div className="origin-top-left" style={{
        width: `${100 / scale}%`,
        height: `${100 / scale}%`,
        transform: `scale(${scale})`,
      }}>
        <ChatPanel minimal fillHeight hideSpectatorNotice />
      </div>
    </section>
  );
}
