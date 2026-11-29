/// <reference types="vite/client" />

// @wterm/dom ships its terminal stylesheet as a package subpath export without
// a type declaration; the import is handled by Vite at build time.
declare module "@wterm/dom/css";
declare module "@wterm/dom/src/terminal.css";
