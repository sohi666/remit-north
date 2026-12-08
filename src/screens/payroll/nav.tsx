/** Tiny stack navigation inside "My payroll" (the app has no router). */
import React, { createContext, useContext } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'setup' }
  | { name: 'employees' }
  | { name: 'employee'; id?: string }
  | { name: 'run'; id: string }
  | { name: 'runs' }
  | { name: 'remit' }
  | { name: 'settings' };

export interface Nav {
  push: (r: Route) => void;
  pop: () => void;
  reset: (r: Route) => void;
}

export const NavCtx = createContext<Nav | null>(null);

export function useNav(): Nav {
  const v = useContext(NavCtx);
  if (!v) throw new Error('NavCtx missing');
  return v;
}

export function NavProvider({ value, children }: { value: Nav; children: React.ReactNode }) {
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}
