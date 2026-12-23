import { createContext, useContext } from 'react';
import type { NavItem } from '../layout/MobileNav';

export const AppMenuContext = createContext<NavItem[]>([]);
export const useAppMenu = () => useContext(AppMenuContext);
