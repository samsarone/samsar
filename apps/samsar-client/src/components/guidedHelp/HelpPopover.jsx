import { useCallback, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { arrow, autoUpdate, flip, hide, offset, shift, size, useFloating } from '@floating-ui/react-dom';
import { FiArrowUp, FiChevronRight, FiX } from 'react-icons/fi';
import './helpPopover.css';

const viewportPadding = 12;
const controlSelector = 'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex="0"]';

function describedControl(anchor) {
  return anchor?.matches(controlSelector) ? anchor : anchor?.querySelector(controlSelector) || anchor;
}

function fitVisualViewport({ elements }) {
  // Pinch zoom and the software keyboard can shrink the visual viewport independently of vw/vh.
  const viewport = window.visualViewport;
  const { style } = elements.floating;
  style.maxWidth = Math.max(0, (viewport?.width ?? window.innerWidth) - 2 * viewportPadding) + 'px';
  style.maxHeight = Math.max(0, (viewport?.height ?? window.innerHeight) - 2 * viewportPadding) + 'px';
}

export default function HelpPopover({ anchor, unanchored = false, text, actionLabel, onAction, dismissLabel, onDismiss, onVisible }) {
  const textId = useId();
  const arrowRef = useRef(null);
  const previousFocus = useRef(null);
  const { refs, elements, floatingStyles, placement, middlewareData, isPositioned } = useFloating({
    elements: { reference: anchor },
    placement: 'bottom',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(20),
      flip({ padding: viewportPadding, crossAxis: false, fallbackPlacements: ['top', 'right', 'left'] }),
      shift({ padding: viewportPadding, crossAxis: true }),
      size({ apply: fitVisualViewport }),
      arrow({ element: arrowRef, padding: 12 }),
      hide(),
    ],
  });
  const detached = !anchor && unanchored;
  const visible = detached || Boolean(anchor && isPositioned && !middlewareData.hide?.referenceHidden);

  useEffect(() => {
    if (visible) onVisible?.();
  }, [visible, onVisible]);

  useEffect(() => {
    if (!anchor || !visible) return;
    const control = describedControl(anchor);
    const attribute = 'aria-describedby';
    const descriptions = () => (control.getAttribute(attribute) || '').split(/\s+/).filter(Boolean);
    control.setAttribute(attribute, [...new Set([...descriptions(), textId])].join(' '));
    return () => {
      const remaining = descriptions().filter(id => id !== textId);
      if (remaining.length) control.setAttribute(attribute, remaining.join(' '));
      else control.removeAttribute(attribute);
    };
  }, [anchor, textId, visible]);

  const dismiss = useCallback(() => {
    if (elements.floating?.contains(document.activeElement)) {
      const destination = previousFocus.current?.isConnected ? previousFocus.current : describedControl(anchor);
      destination?.focus?.({ preventScroll: true });
    }
    onDismiss();
  }, [anchor, elements.floating, onDismiss]);

  useEffect(() => {
    if (!visible) return;
    const keyDown = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) dismiss();
    };
    document.addEventListener('keydown', keyDown);
    return () => document.removeEventListener('keydown', keyDown);
  }, [dismiss, visible]);

  if ((!anchor && !detached) || typeof document === 'undefined') return null;
  return createPortal(
    <aside
      ref={refs.setFloating}
      data-guided-help-popover=""
      data-side={detached ? 'detached' : placement}
      className="guided-help-popover"
      aria-labelledby={textId}
      style={detached ? undefined : { ...floatingStyles, visibility: visible ? 'visible' : 'hidden' }}
      onFocusCapture={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) previousFocus.current = event.relatedTarget;
      }}
    >
      {anchor && (
        <span
          ref={arrowRef}
          aria-hidden="true"
          className="guided-help-pointer"
          style={{ left: middlewareData.arrow?.x, top: middlewareData.arrow?.y }}
        ><FiArrowUp /></span>
      )}
      <div className="guided-help-surface">
        <div className="guided-help-message">
          <p id={textId} role="status">{text}</p>
          <button type="button" className="guided-help-close" aria-label={dismissLabel} title={dismissLabel} onClick={dismiss}>
            <FiX aria-hidden="true" />
          </button>
        </div>
        {actionLabel && onAction && (
          <div className="guided-help-actions">
            <button type="button" className="guided-help-next" onClick={onAction}>
              {actionLabel}<FiChevronRight aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </aside>,
    document.body,
  );
}
