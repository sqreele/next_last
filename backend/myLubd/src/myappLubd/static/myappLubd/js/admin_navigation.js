'use strict';

{
    const sidebar = document.getElementById('nav-sidebar');
    if (sidebar) {
        const filter = sidebar.querySelector('#nav-filter');
        const groups = [...sidebar.querySelectorAll('[data-nav-group]')];
        const preferences = new Map();

        for (const group of groups) {
            const key = `staymaint.admin.navGroup.${group.dataset.navGroup}`;
            let expanded = group.open;
            try {
                expanded = expanded || localStorage.getItem(key) === 'true';
            } catch {
                // The menu can still be used when browser storage is disabled.
            }
            preferences.set(group, expanded);
            group.open = expanded;

            group.querySelector('summary').addEventListener('click', () => {
                if (filter.value) return;
                const next = !group.open;
                preferences.set(group, next);
                try {
                    localStorage.setItem(key, String(next));
                } catch {
                    // Keep the preference in memory for this page.
                }
            });
        }

        function updateGroups() {
            const query = filter.value.toLowerCase();
            let anyMatches = false;
            for (const group of groups) {
                let matches = false;
                for (const row of group.querySelectorAll('tr')) {
                    const name = row.querySelector('th').textContent.trim().toLowerCase();
                    const visible = name.includes(query);
                    row.style.display = visible ? '' : 'none';
                    matches = matches || visible;
                }
                group.hidden = Boolean(query) && !matches;
                group.open = query ? matches : preferences.get(group);
                anyMatches = anyMatches || matches;
            }
            filter.classList.toggle('no-results', Boolean(query) && !anyMatches);
        }

        // Django restores the sidebar filter from session storage before this runs.
        for (const event of ['input', 'change', 'keyup']) {
            filter.addEventListener(event, updateGroups);
        }
        updateGroups();
    }
}
