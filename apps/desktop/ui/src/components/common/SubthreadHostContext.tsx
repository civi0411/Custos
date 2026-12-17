import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { SubthreadPeekDrawer, type SubthreadPeekTarget } from './SubthreadPeekDrawer';

interface SubthreadHostContextValue {
  openSubthread: (target: SubthreadPeekTarget) => void;
  closeSubthread: () => void;
}

const SubthreadHostContext = createContext<SubthreadHostContextValue>({
  openSubthread: () => {},
  closeSubthread: () => {},
});

export const useSubthreadHost = (): SubthreadHostContextValue => useContext(SubthreadHostContext);

export const SubthreadHostProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [target, setTarget] = useState<SubthreadPeekTarget | null>(null);

  const openSubthread = useCallback((next: SubthreadPeekTarget) => {
    setTarget(next);
  }, []);

  const closeSubthread = useCallback(() => {
    setTarget(null);
  }, []);

  const value = useMemo(
    () => ({ openSubthread, closeSubthread }),
    [openSubthread, closeSubthread],
  );

  return (
    <SubthreadHostContext.Provider value={value}>
      {children}
      <SubthreadPeekDrawer target={target} onClose={closeSubthread} />
    </SubthreadHostContext.Provider>
  );
};
