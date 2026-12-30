import { formatDistance, formatElevation } from './format.js';
import { t, units } from './i18n.js';
import { classifyWaypoint, INSIGHT_KEYS } from './waypoint-insights.js';
import { iconElement, setIcon } from './icons.js';

/**
 * Scrollable waypoint overview. It is deliberately a list rather than a search box: hikers scan the route in
 * order, then click the camp, pass or photo stop they need.
 */
export function createWaypointOverview({ el, onSelect, onLayoutChange, onOpen }) {
  let lifecycle = null;
  let panel = null;
  let filterTrigger = null;
  let filterMenu = null;
  let list = null;
  let closeButton = null;
  let toggleButton = null;
  let currentItems = [];
  let selectedIndex = -1;
  let activeFilter = 'all';
  let openPopover = null;
  let currentRow = null;
  let hasPinnedRow = false;
  let insights = new WeakMap();
  const rowToItem = new WeakMap();
  const memberToRow = new Map();
  let photoIconTemplate = null;
  let noteIconTemplate = null;

  function clonePhotoIcon() {
    if (!photoIconTemplate) photoIconTemplate = iconElement('photo-export', { size: 12 });
    return photoIconTemplate.cloneNode(true);
  }

  function cloneNoteIcon() {
    if (!noteIconTemplate) noteIconTemplate = iconElement('text-title', { size: 12 });
    return noteIconTemplate.cloneNode(true);
  }

  function insightOf(item) {
    let insight = insights.get(item.stop.point);
    if (!insight) {
      insight = classifyWaypoint(item.stop.point);
      insights.set(item.stop.point, insight);
    }
    return insight;
  }

  function closePopover(restoreFocus = false) {
    if (!openPopover) return;
    const { trigger, menu } = openPopover;
    trigger.setAttribute('aria-expanded', 'false');
    menu.remove();
    openPopover = null;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function positionPopover(menu, trigger) {
    const anchor = trigger.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const margin = 8;
    const gap = 4;
    let left = anchor.right - bounds.width;
    let top = anchor.bottom + gap;
    left = Math.max(margin, Math.min(left, innerWidth - margin - bounds.width));
    if (top + bounds.height > innerHeight - margin) top = anchor.top - bounds.height - gap;
    top = Math.max(margin, top);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function openMenu(trigger, menu) {
    closePopover();
    document.body.append(menu);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    openPopover = { trigger, menu };
    positionPopover(menu, trigger);
    (menu.querySelector('[aria-checked="true"]') || menu.querySelector('button'))?.focus({ preventScroll: true });
  }

  function setActiveRow(nextRow) {
    if (currentRow === nextRow) return;
    if (currentRow) {
      currentRow.classList.remove('selected');
      currentRow.removeAttribute('aria-current');
    }
    currentRow = nextRow || null;
    if (currentRow) {
      currentRow.classList.add('selected');
      currentRow.setAttribute('aria-current', 'true');
    }
  }

  function activateRow(row) {
    const item = rowToItem.get(row);
    if (!item) return;
    selectedIndex = item.index;
    setActiveRow(row);
    if (document.body?.classList.contains('mobile-hud')) {
      close({ restoreFocus: false });
    }
    onSelect(item.navIndex);
  }

  function build() {
    if (!lifecycle) lifecycle = new AbortController();
    panel = el('aside', 'waypoint-overview');
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.tabIndex = -1;

    const header = el('div', 'waypoint-overview-header');
    const title = el('strong', null, t('overview.title'));
    title.id = 'waypoint-overview-title';
    panel.setAttribute('aria-labelledby', title.id);
    const headerActions = el('div', 'waypoint-overview-header-actions');
    filterTrigger = el('button', 'waypoint-filter-trigger');
    filterTrigger.type = 'button';
    filterTrigger.dataset.filterTrigger = '';
    filterTrigger.setAttribute('aria-haspopup', 'menu');
    filterTrigger.setAttribute('aria-expanded', 'false');
    filterTrigger.addEventListener('click', () => {
      if (filterTrigger.getAttribute('aria-expanded') === 'true') closePopover();
      else openMenu(filterTrigger, filterMenu);
    });
    closeButton = el('button', 'close');
    closeButton.type = 'button';
    setIcon(closeButton, 'close');
    closeButton.title = t('overview.close');
    closeButton.setAttribute('aria-label', t('overview.close'));
    closeButton.addEventListener('click', close);
    headerActions.append(filterTrigger, closeButton);
    header.append(title, headerActions);
    filterMenu = el('div', 'waypoint-popover waypoint-filter-menu');
    filterMenu.hidden = true;
    filterMenu.setAttribute('role', 'menu');
    list = el('div', 'waypoint-overview-list');
    // Event delegation avoids binding hundreds of per-row listeners on large tracks.
    list.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      const row = event.target.closest('.waypoint-overview-item');
      if (row) activateRow(row);
    });
    list.addEventListener('keydown', (event) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof Element)) return;
      if (event.target.classList.contains('waypoint-overview-item')) {
        event.preventDefault();
        activateRow(event.target);
      }
    });
    panel.append(header, list);
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (openPopover) return;
      close();
    });
    list.addEventListener('scroll', () => {
      if (openPopover) positionPopover(openPopover.menu, openPopover.trigger);
    }, { passive: true });
    document.addEventListener('pointerdown', (event) => {
      if (!openPopover) return;
      if (openPopover.menu.contains(event.target) || openPopover.trigger.contains(event.target)) return;
      closePopover();
    }, { signal: lifecycle.signal });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !openPopover) return;
      event.preventDefault();
      event.stopPropagation();
      closePopover(true);
    }, { signal: lifecycle.signal, capture: true });
    window.addEventListener('resize', () => closePopover(), { signal: lifecycle.signal });
    document.body.append(panel);
  }

  function filterLabel(choice) {
    const key = choice.key === 'all' ? 'overview.all'
      : choice.key === 'important' ? 'overview.important'
      : choice.key === 'photos' ? 'overview.photos'
      : `insight.${choice.key}`;
    return `${t(key)} ${choice.count}`;
  }

  function renderFilters() {
    const counts = Object.fromEntries(INSIGHT_KEYS.map((key) => [key, 0]));
    let important = 0;
    let photos = 0;
    for (const item of currentItems) {
      const insight = insightOf(item);
      if (insight.important) important += 1;
      if (item.stop.photos.length > 0) photos += 1;
      for (const category of insight.categories) counts[category.key] += 1;
    }
    const choices = [{ key: 'all', count: currentItems.length }];
    if (important > 0) choices.push({ key: 'important', count: important });
    if (photos > 0) choices.push({ key: 'photos', count: photos });
    for (const key of INSIGHT_KEYS) {
      if (counts[key] > 0) choices.push({ key, count: counts[key] });
    }
    if (!choices.some((choice) => choice.key === activeFilter)) activeFilter = 'all';
    filterMenu.replaceChildren();
    if (choices.length <= 1) {
      filterTrigger.hidden = true;
      return;
    }
    filterTrigger.hidden = false;
    const current = choices.find((choice) => choice.key === activeFilter);
    const currentLabel = filterLabel(current);
    filterTrigger.replaceChildren(
      el('span', 'waypoint-filter-label', `${t('overview.filter')} · ${currentLabel}`),
      iconElement('chevron-down', { size: 12, className: 'waypoint-filter-chevron' }),
    );
    filterTrigger.lastElementChild.setAttribute('aria-hidden', 'true');
    filterTrigger.title = t('overview.filterTitle');
    filterTrigger.setAttribute('aria-label', `${t('overview.filterTitle')}: ${currentLabel}`);
    for (const choice of choices) {
      const button = el('button', 'insight-filter');
      button.type = 'button';
      button.dataset.filter = choice.key;
      button.setAttribute('role', 'menuitemradio');
      button.textContent = filterLabel(choice);
      button.classList.toggle('active', activeFilter === choice.key);
      button.setAttribute('aria-checked', String(activeFilter === choice.key));
      button.addEventListener('click', () => {
        activeFilter = choice.key;
        render();
        filterTrigger.focus({ preventScroll: true });
      });
      filterMenu.append(button);
    }
  }

  function scrollCurrentIntoView() {
    if (!panel || panel.hidden || !currentRow) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = currentRow.getBoundingClientRect();
    if (rowBox.top < listBox.top) list.scrollTop -= listBox.top - rowBox.top;
    else if (rowBox.bottom > listBox.bottom) list.scrollTop += rowBox.bottom - listBox.bottom;
  }

  function render() {
    if (!panel) return;
    closePopover();
    panel.querySelector('.waypoint-overview-header strong').textContent = t('overview.title');
    closeButton.title = t('overview.close');
    closeButton.setAttribute('aria-label', t('overview.close'));
    renderFilters();
    memberToRow.clear();
    currentRow = null;
    hasPinnedRow = false;

    const visible = currentItems.filter((item) => {
      const insight = insightOf(item);
      if (activeFilter === 'all') return true;
      if (activeFilter === 'important') return insight.important;
      if (activeFilter === 'photos') return item.stop.photos.length > 0;
      return insight.categories.some((category) => category.key === activeFilter);
    });
    const selectedItem = currentItems.find((item) =>
      (item.members || [item.index]).includes(selectedIndex));
    const selectedVisible = selectedItem && visible.includes(selectedItem);
    const fragment = document.createDocumentFragment();

    function makeRow(item, { pinned = false } = {}) {
      const { stop, index } = item;
      const insight = insightOf(item);
      const row = el('div', 'waypoint-overview-item');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.dataset.waypoint = String(index);
      if (insight.primary) {
        row.classList.add(`insight-${insight.primary}`);
        row.dataset.primary = insight.primary;
      }
      if (insight.important) row.classList.add('important');

      const rail = el('span', 'waypoint-rail');
      rail.setAttribute('aria-hidden', 'true');
      const node = el('span', 'waypoint-node');
      if (insight.primary) node.classList.add(`insight-${insight.primary}`);
      rail.append(node);

      const body = el('span', 'waypoint-item-body');
      const heading = el('span', 'heading');
      const name = stop.point.name || t('label.waypoint');
      if (pinned) heading.append(el('span', 'waypoint-current-label', t('overview.current')));
      const nameEl = el('strong', null, name);
      nameEl.title = name;
      heading.append(nameEl);
      if (insight.categories.length > 0) {
        const badges = el('span', 'waypoint-insight-badges');
        for (const category of insight.categories) {
          const badge = el('span', `waypoint-insight-badge insight-${category.key}`, t(`insight.${category.key}`));
          if (category.confidence === 'medium') {
            badge.classList.add('possible');
            badge.title = t('overview.mediumConfidence');
          }
          badges.append(badge);
        }
        heading.append(badges);
      }
      body.append(heading);

      const subRow = el('span', 'waypoint-sub-row');
      subRow.append(el('span', 'number', `#${index + 1}`));
      if (stop.photos.length > 0) {
        const photoChip = el('span', `waypoint-meta-chip is-photo${stop.photos.length > 1 ? ' is-multi' : ''}`);
        photoChip.title = units(stop.photos.length, 'photo');
        photoChip.append(clonePhotoIcon(), document.createTextNode(String(stop.photos.length)));
        subRow.append(photoChip);
      }
      if (stop.mergedCount > 1) {
        const mergedChip = el('span', 'waypoint-meta-chip is-merged', `\u00d7${stop.mergedCount}`);
        mergedChip.title = t('overview.merged', { count: stop.mergedCount });
        subRow.append(mergedChip);
      }
      if (stop.point.description) {
        const noteChip = el('span', 'waypoint-meta-chip is-note');
        noteChip.title = stop.point.description;
        noteChip.setAttribute('aria-hidden', 'true');
        noteChip.append(cloneNoteIcon());
        subRow.append(noteChip);
      }
      body.append(subRow);
      if (stop.point.description) body.append(el('span', 'description', stop.point.description));

      const hasDist = Number.isFinite(stop.along);
      const hasEle = stop.point.ele !== undefined;
      const metrics = el('span', 'waypoint-metrics meta');
      if (hasDist) metrics.append(el('span', 'waypoint-metric-dist', formatDistance(stop.along)));
      if (hasEle) metrics.append(el('span', 'waypoint-metric-ele', formatElevation(stop.point.ele)));

      row.append(rail, body, metrics);

      const members = item.members || [index];
      const selected = members.includes(selectedIndex);
      row.classList.toggle('selected', selected);
      row.classList.toggle('current-pinned', pinned);
      if (selected) {
        row.setAttribute('aria-current', 'true');
        currentRow = row;
      }
      rowToItem.set(row, item);
      if (!pinned) {
        for (const member of members) memberToRow.set(member, row);
      }
      fragment.append(row);
    }

    if (selectedItem && !selectedVisible) {
      hasPinnedRow = true;
      makeRow(selectedItem, { pinned: true });
    }
    for (const item of visible) makeRow(item);
    if (visible.length === 0 && !selectedItem) {
      fragment.append(el('p', 'waypoint-overview-empty', t('overview.empty')));
    }
    list.replaceChildren(fragment);
    requestAnimationFrame(scrollCurrentIntoView);
  }

  function open(items, index) {
    if (!panel) build();
    onOpen?.();
    currentItems = items;
    selectedIndex = index;
    render();
    panel.hidden = false;
    toggleButton?.setAttribute('aria-expanded', 'true');
    closeButton.focus({ preventScroll: true });
    onLayoutChange?.();
  }

  function close({ restoreFocus = true } = {}) {
    if (!panel || panel.hidden) return;
    closePopover();
    panel.hidden = true;
    toggleButton?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggleButton?.focus({ preventScroll: true });
    onLayoutChange?.();
  }

  return {
    attachButton(button) {
      toggleButton = button;
      button.setAttribute('aria-expanded', 'false');
    },
    toggle(items, index) {
      if (panel?.hidden === false) close();
      else open(items, index);
    },
    refresh(items, index) {
      const sameItems = items === currentItems;
      currentItems = items;
      selectedIndex = index;
      if (!panel || panel.hidden) return;
      if (sameItems && !hasPinnedRow) {
        const targetRow = memberToRow.get(index);
        if (targetRow || index < 0) {
          setActiveRow(targetRow || null);
          requestAnimationFrame(scrollCurrentIntoView);
          return;
        }
      }
      render();
    },
    relabel(items, index) {
      insights = new WeakMap();
      currentItems = items;
      selectedIndex = index;
      if (panel) render();
    },
    close,
    open,
    isOpen: () => Boolean(panel) && !panel.hidden,
    destroy() {
      closePopover();
      lifecycle?.abort();
      lifecycle = null;
      panel?.remove();
      panel = null;
      filterTrigger = null;
      filterMenu = null;
      list = null;
      closeButton = null;
      currentRow = null;
      memberToRow.clear();
    },
  };
}
