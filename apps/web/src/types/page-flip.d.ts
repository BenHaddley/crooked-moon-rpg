declare module "page-flip" {
  export interface PageFlipEvent<T = unknown> { data: T; object: PageFlip }
  export interface PageFlipSettings {
    width: number; height: number; size?: "fixed" | "stretch"; minWidth?: number; maxWidth?: number;
    minHeight?: number; maxHeight?: number; showCover?: boolean; usePortrait?: boolean; flippingTime?: number;
    maxShadowOpacity?: number; mobileScrollSupport?: boolean; clickEventForward?: boolean;
  }
  export class PageFlip {
    constructor(element: HTMLElement, settings: PageFlipSettings);
    loadFromHTML(elements: NodeListOf<HTMLElement> | HTMLElement[]): void;
    updateFromHtml(elements: NodeListOf<HTMLElement> | HTMLElement[]): void;
    on(name: "flip", callback: (event: PageFlipEvent<number>) => void): void;
    turnToPage(page: number): void;
    flip(page: number, corner: "top" | "bottom"): void;
    flipNext(corner: "top" | "bottom"): void;
    flipPrev(corner: "top" | "bottom"): void;
    destroy(): void;
  }
}
