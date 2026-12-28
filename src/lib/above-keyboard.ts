import { useEffect, type RefObject } from "react";

const EDGE = 8, KEYBOARD = 120;

/**
 * Keeps an open dialog in the part of the screen a phone's keyboard leaves free, with the field
 * being typed in on view. The keyboard lies over the page without resizing it, so CSS cannot tell.
 */
export function useAboveKeyboard(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const node = dialog.current, view = window.visualViewport;
    if (!node || !view) return;
    let width = view.width, full = view.height, seen = "";
    const fit = () => {
      if (view.width !== width) { width = view.width; full = view.height; }
      full = Math.max(full, view.height);
      const field = node.querySelector<HTMLInputElement>("input:not([type=radio]):focus");
      if (view.scale > 1.01 || full - view.height < KEYBOARD) {
        node.style.removeProperty("margin-block");
        node.style.removeProperty("max-block-size");
        seen = "";
        return;
      }
      node.style.marginBlock = `${view.offsetTop + EDGE}px auto`;
      node.style.maxBlockSize = `${view.height - EDGE * 2}px`;
      if (!field) return;
      // Only for a new field or a new size: scrolling by hand must be left alone.
      const now = `${field.id} ${view.height}`;
      if (now === seen) return;
      seen = now;
      const header = node.querySelector("header")?.offsetHeight ?? 0, box = node.getBoundingClientRect();
      const top = field.getBoundingClientRect().top - 34 - header - box.top, bottom = (field.form ?? field).getBoundingClientRect().bottom + 12 - box.bottom;
      // The button below comes into view as well, as far as the field and its label stay.
      node.scrollTop += top < 0 ? top : Math.max(0, Math.min(top, bottom));
    };
    const later = () => requestAnimationFrame(fit);
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    node.addEventListener("focusin", later);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
      node.removeEventListener("focusin", later);
    };
  }, [dialog]);
}
