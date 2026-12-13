(() => {
  const tabs = Array.from(document.querySelectorAll('.demo-tab'));
  const panels = Array.from(document.querySelectorAll('.demo-panel'));

  function selectTab(tab, moveFocus = false) {
    const target = tab.getAttribute('aria-controls');
    tabs.forEach(item => {
      const active = item === tab;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
    });
    panels.forEach(panel => { panel.hidden = panel.id !== target; });
    if (moveFocus) tab.focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      let next;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else return;
      event.preventDefault();
      selectTab(tabs[next], true);
    });
  });

  panels.forEach(panel => {
    const badge = document.querySelector(`[data-count-for="${panel.id}"]`);
    if (!badge) return;
    badge.setAttribute('aria-live', 'polite');
    const updateCount = () => {
      const remaining = panel.querySelectorAll('.task-check:not(:checked)').length;
      badge.textContent = `${remaining} 項`;
    };
    panel.querySelectorAll('.task-check').forEach(checkbox => {
      checkbox.addEventListener('change', updateCount);
    });
    updateCount();
  });
})();
