import { useEffect, useState } from 'react';

const targetSelector = '[data-help-target], [data-help-credit-blocked="true"]';
const blockingSelector = '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"], dialog[open], [aria-modal="true"], [data-help-assistant-open="true"], [data-help-playing="true"]';
const mediaSelector = 'video[controls], audio[controls]';
const watchedSelector = [targetSelector, blockingSelector, mediaSelector].join(', ');
const surfaceEvents = ['focusin', 'focusout', 'visibilitychange', 'fullscreenchange', 'play', 'pause', 'ended', 'emptied'];
const initial = { targets: new Map(), blockedControl: null, creditBlocked: false, paused: true, editing: false };

function isRendered(element) {
  return element.isConnected && !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

// Check the visible part of the control. A fixed toolbar or another panel can
// obscure it even when IntersectionObserver reports that it intersects.
function canPointTo(element, intersections) {
  if (intersections.get(element) === false || !isRendered(element)) return false;
  const rect = element.getBoundingClientRect();
  const left = Math.max(0, rect.left);
  const right = Math.min(window.innerWidth, rect.right);
  const top = Math.max(0, rect.top);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return false;
  if (!document.elementsFromPoint) return true;
  const x = (left + right) / 2;
  return [(top + bottom) / 2, top + Math.min(12, (bottom - top) / 2)].some(y => {
    const hit = document.elementsFromPoint(x, y).find(el => !el.closest('[data-guided-help-popover]'));
    return hit && element.contains(hit);
  });
}

function isEditingField(element) {
  if (element instanceof HTMLInputElement) {
    return ['text', 'email', 'url', 'search', 'password', 'tel', 'number', 'date', 'time'].includes(element.type);
  }
  return Boolean(element?.closest('textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]'));
}

function sameSurface(a, b) {
  return a.paused === b.paused && a.editing === b.editing && a.blockedControl === b.blockedControl &&
    a.creditBlocked === b.creditBlocked && a.targets.size === b.targets.size &&
    Array.from(b.targets).every(([id, element]) => a.targets.get(id) === element);
}

export default function useHelpSurface() {
  const [surface, setSurface] = useState(initial);
  useEffect(() => {
    let nodes = [];
    let refreshNodes = true;
    let frame = 0;
    let scrollTimer;
    const intersections = new WeakMap();
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      entries.forEach(entry => intersections.set(entry.target, entry.isIntersecting));
      schedule();
    }) : null;

    function inspect() {
      frame = 0;
      if (scrollTimer !== undefined) return;
      if (refreshNodes) {
        const next = Array.from(document.querySelectorAll(watchedSelector));
        if (observer) {
          for (const node of nodes) if (!next.includes(node)) observer.unobserve(node);
          for (const node of next) if (!nodes.includes(node)) observer.observe(node);
        }
        nodes = next;
        refreshNodes = false;
      }
      const next = {
        targets: new Map(), blockedControl: null, creditBlocked: false,
        paused: document.hidden || Boolean(document.fullscreenElement),
        editing: isEditingField(document.activeElement),
      };
      for (const element of nodes) {
        if (element.matches(blockingSelector) && isRendered(element)) next.paused = true;
        if (element.matches(mediaSelector) && !element.paused && !element.ended && isRendered(element)) next.paused = true;
        const credit = element.dataset.helpCreditBlocked === 'true' && isRendered(element);
        if (credit) next.creditBlocked = true;
        if (!element.matches(targetSelector) || element.closest('[aria-busy="true"]') || !canPointTo(element, intersections)) continue;
        if (credit && !next.blockedControl) next.blockedControl = element;
        const id = element.dataset.helpTarget;
        if (id && !next.targets.has(id)) next.targets.set(id, element);
      }
      setSurface(previous => sameSurface(previous, next) ? previous : next);
    }
    function schedule() {
      if (!frame && scrollTimer === undefined) frame = window.requestAnimationFrame(inspect);
    }
    function onScroll(event) {
      if (event.target.closest?.('[data-guided-help-popover]')) return;
      // Don't introduce new controls as they pass through a scrolling editor.
      if (scrollTimer === undefined) setSurface(current => current.paused ? current : { ...current, paused: true });
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        scrollTimer = undefined;
        schedule();
      }, 150);
    }
    // Only rediscover anchors when a page, a conditional tool, or a blocking
    // surface changes. Canvas frames and the hint portal's own updates are ignored.
    function affectsSurface(node) {
      return node.nodeType === 1 && (node.matches(watchedSelector) || (node.childElementCount && node.querySelector(watchedSelector)));
    }
    const mutations = new MutationObserver(records => {
      for (const record of records) {
        if (record.target.closest?.('[data-guided-help-popover]')) continue;
        const relevant = record.type === 'attributes'
          ? nodes.includes(record.target) || affectsSurface(record.target)
          : [...record.addedNodes, ...record.removedNodes].some(affectsSurface);
        if (relevant) {
          refreshNodes = true;
          schedule();
          return;
        }
      }
    });
    mutations.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['data-help-target', 'data-help-credit-blocked', 'data-help-assistant-open', 'data-help-playing', 'role', 'aria-hidden', 'aria-expanded', 'aria-busy', 'aria-modal', 'open', 'inert', 'hidden', 'controls'],
    });
    for (const event of surfaceEvents) {
      document.addEventListener(event, schedule, { capture: true, passive: true });
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    inspect();
    return () => {
      clearTimeout(scrollTimer);
      document.removeEventListener('scroll', onScroll, true);
      observer?.disconnect();
      mutations.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      for (const event of surfaceEvents) {
        document.removeEventListener(event, schedule, true);
      }
    };
  }, []);
  return surface;
}
