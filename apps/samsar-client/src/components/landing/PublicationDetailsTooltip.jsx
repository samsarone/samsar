import { useState } from 'react';
import {
  autoUpdate, flip, FloatingPortal, offset, safePolygon, shift, useClick, useDismiss,
  useFloating, useFocus, useHover, useInteractions, useRole,
} from '@floating-ui/react';
import { MdOutlineInfo } from 'react-icons/md';

export default function PublicationDetailsTooltip({ label, children }) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context, isPositioned } = useFloating({
    open, onOpenChange: setOpen, placement: 'bottom-end', strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  const hover = useHover(context, { mouseOnly: true, delay: { open: 120 }, handleClose: safePolygon() });
  const focus = useFocus(context);
  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'tooltip' });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, click, dismiss, role]);

  return <>
    <button type="button" ref={refs.setReference} {...getReferenceProps()} aria-label={label}
      className="absolute end-1 top-1 grid size-11 place-items-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-focus">
      <span className="grid size-7 place-items-center rounded-full bg-black/70 shadow-sm ring-1 ring-inset ring-white/20 backdrop-blur-sm">
        <MdOutlineInfo aria-hidden="true" className="size-4" />
      </span>
    </button>
    {open && <FloatingPortal>
      <div ref={refs.setFloating} style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }} {...getFloatingProps()}
        className="z-[11050] max-h-[calc(100dvh-1rem)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-line bg-surface px-3.5 py-3 text-xs text-fg shadow-xl">
        {children}
      </div>
    </FloatingPortal>}
  </>;
}
