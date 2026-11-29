import { createContext } from "react";

/** The shell's top bar shows the page title; pages report it here. */
export const PageTitleContext = createContext<((title: string | null) => void) | null>(null);
