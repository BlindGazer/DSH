import styles from '../../src/client/features/settings/codexFooterStyles.module.scss';

// В демо один экземпляр Hub. Измеряем геометрию браузера, а не значения из таблицы стилей.
export function measurePanel() {
    const footer = document.querySelector(`.${styles.footer}`);
    if (!footer) return [];
    const width = footer.getBoundingClientRect().width;
    return Array.from(footer.querySelectorAll(`.${styles.row}`), row => {
        const bounds = (name?: string) => row.querySelector(`.${name}`)?.getBoundingClientRect();
        const bar = bounds(styles.modelsEnabledSegments);
        const group = bounds(styles.modelsUsageGroup);
        const metrics = bounds(styles.quotaCharts);
        const limits = bounds(styles.modelsUsageIndicators);
        const actions = bounds(styles.modelsUsageActions);
        const identity = bounds(styles.accountName);
        const rings = row.querySelectorAll('.dsh-circular-progress');
        if (!bar || !metrics || !limits || !actions || !identity || !group || !width) return 'N/A';
        const aligned =
            width <= 605
                ? metrics.top >= Math.max(identity.bottom, actions.bottom)
                : metrics.right < actions.left && identity.right < metrics.left;
        const gap = width <= 360 ? 8 : 12;
        const stacked = width <= 285 || group.width + limits.width + gap > metrics.width + 0.1;
        const edge = stacked
            ? limits.top >= group.bottom && Math.abs(limits.left - metrics.left) < 1
            : limits.top < group.bottom &&
              (width <= 605 ? Math.abs(limits.right - metrics.right) < 1 : Math.abs(limits.left - group.right - gap) < 1);
        const size = Math.round(bar.width) === (width <= 360 ? 72 : 98) && bar.height === 4;
        const circles = Array.from(rings, ring => ring.getBoundingClientRect());
        const ok =
            aligned &&
            edge &&
            size &&
            Math.abs(actions.right - row.getBoundingClientRect().right) < 1 &&
            circles.length > 0 &&
            circles.every(box => box.width === 20 && box.height === 20) &&
            row.scrollWidth <= row.clientWidth;
        const name = row.querySelector('strong')?.textContent;
        return `${name}: ${Math.round(bar.width)} x ${bar.height} px | ${circles.map(box => `${box.width} x ${box.height} px`).join(', ')} | ${ok ? 'OK' : 'FAIL'}`;
    });
}
