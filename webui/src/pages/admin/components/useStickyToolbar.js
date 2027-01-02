// Sticky Toolbar
// Purpose: Keeps sticky configuration section headings directly below their page's action toolbar.
import { useEffect, useRef } from 'react';

export default function useStickyToolbar() {
  const editorRef = useRef(null);
  const toolbarRef = useRef(null);

  useEffect(() => {
    const editor = editorRef.current;
    const toolbar = toolbarRef.current;
    if (!editor || !toolbar) return undefined;

    /*
      The action toolbar can wrap differently at each viewport width, so a
      fixed CSS offset would eventually let section headings overlap it. Feed
      its real rendered height into one local CSS variable instead; every
      sticky configuration CardFrame can then meet the toolbar exactly.
    */
    const updateStickyOffset = () => {
      editor.style.setProperty('--configuration-sticky-top', `${toolbar.offsetHeight}px`);
    };
    updateStickyOffset();

    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(updateStickyOffset)
      : null;
    observer?.observe(toolbar);
    window.addEventListener('resize', updateStickyOffset);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateStickyOffset);
      editor.style.removeProperty('--configuration-sticky-top');
    };
  }, []);

  return { editorRef, toolbarRef };
}
