// Tabs
// Purpose: Defines the Tabs module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { createContext, useCallback, useContext, useMemo, useState, useEffect } from 'react';
import { themeGapClass, themeStackClass } from '../../themes/index.js';

const TabsContext = createContext(null);

function useTabsContext() {
  const context = useContext(TabsContext);
  if (!context) {
    throw new Error('Tabs components must be used within a <Tabs> provider.');
  }
  return context;
}

const TAB_STYLES = {
  base: 'flex-1 px-0.5 py-0.5 text-sm font-medium focus-visible:outline-solid focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-slate-500 rounded-md border border-slate-800',
  active: 'bg-sky-600 text-white border-white',
  inactive: 'bg-zinc-900 text-slate-300 hover:bg-sky-500 hover:text-white',
};

function classNames(...parts) {
  return parts.filter(Boolean).join(' ');
}

export default function Tabs({ children, defaultTab, currentTab, onTabChange }) {
  const [internalTab, setInternalTab] = useState(defaultTab ?? null);
  const [tabOrder, setTabOrder] = useState([]);

  const registerTab = useCallback((id) => {
    if (!id) {
      return () => {};
    }

    setTabOrder((prev) => {
      if (prev.includes(id)) {
        return prev;
      }
      return [...prev, id];
    });

    return () =>
      setTabOrder((prev) => {
        if (!prev.includes(id)) {
          return prev;
        }
        return prev.filter((existing) => existing !== id);
      });
  }, []);

  const activeTab = currentTab ?? internalTab ?? tabOrder[0] ?? null;

  useEffect(() => {
    if (defaultTab && currentTab === undefined) {
      setInternalTab(defaultTab);
    }
  }, [defaultTab, currentTab]);

  const setActiveTab = useCallback(
    (id) => {
      if (!id) {
        return;
      }
      if (currentTab === undefined) {
        setInternalTab(id);
      }
      if (onTabChange) {
        onTabChange(id);
      }
    },
    [currentTab, onTabChange]
  );

  const value = useMemo(
    () => ({
      activeTab,
      setActiveTab,
      registerTab,
    }),
    [activeTab, setActiveTab, registerTab]
  );

  return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}

export function TabList({ children, className = '' }) {
  return (
    <div
      className={classNames(
        'panel-section overflow-hidden border border-neutral-500/60 bg-neutral-900/95 p-0.5',
        className
      )}
    >
      {/* Wrapping is driven by the selector's actual contents and allocated width,
          so the same tabs remain compact in wide panels and readable in sidebars. */}
      <div className={`flex flex-wrap ${themeGapClass}`}>{children}</div>
    </div>
  );
}

export function Tab({ id, children, className = '' }) {
  const { activeTab, setActiveTab, registerTab } = useTabsContext();

  useEffect(() => registerTab(id), [id, registerTab]);

  const isActive = activeTab === id;

  const buttonClassName = classNames(
    TAB_STYLES.base,
    isActive ? TAB_STYLES.active : TAB_STYLES.inactive,
    className
  );

  return (
    <button
      type="button"
      className={buttonClassName}
      onClick={() => setActiveTab(id)}
      aria-pressed={isActive}
    >
      {children}
    </button>
  );
}

export function TabPanels({ children, className = '' }) {
  return <div className={classNames('mt-0', themeStackClass, className)}>{children}</div>;
}

export function TabPanel({ id, children }) {
  const { activeTab } = useTabsContext();
  const isActive = activeTab === id;

  return isActive ? <>{children}</> : null;
}
