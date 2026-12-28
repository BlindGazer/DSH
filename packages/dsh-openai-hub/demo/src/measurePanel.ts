import styles from '../../src/client/features/settings/codexFooterStyles.module.scss';

// В демо один экземпляр Hub. Измеряем геометрию браузера, а не значения из таблицы стилей.
export function measurePanel(noData: string) {
    const footer = document.querySelector(`.${styles.footer}`);
    if (!footer) return [];
    const width = footer.getBoundingClientRect().width;
    return Array.from(footer.querySelectorAll(`.${styles.row}`), row => {
        const bounds = (name?: string) => row.querySelector(`.${name}`)?.getBoundingClientRect();
        const bar = bounds(styles.modelsEnabledSegments);
        const group = bounds(styles.modelsUsageGroup);
        const metrics = bounds(styles.quotaCharts);
        const indicators = row.querySelector(`.${styles.modelsUsageIndicators}`);
        const limits = indicators?.getBoundingClientRect();
        const actions = bounds(styles.modelsUsageActions);
        const identity = bounds(styles.accountName);
        const rings = row.querySelectorAll(`.${styles.quotaIndicator} > svg`);
        if (!bar || !metrics || !limits || !actions || !identity || !group || !width) return 'N/A';
        const narrow = width < 540;
        const centered = Math.abs(group.left - metrics.left - (metrics.right - limits.right)) < 1;
        const aligned = narrow
            ? metrics.top >= Math.max(identity.bottom, actions.bottom) && Math.abs(group.left - metrics.left) < 1
            : centered && metrics.right < actions.left && identity.right < metrics.left && bar.top >= group.top + 20 && limits.height <= 22;
        const gap = width <= 360 ? 8 : narrow ? 12 : width <= 605 ? 16 : 24;
        const stacked = width <= 285 || (narrow && group.width + limits.width + gap > metrics.width + 0.1);
        const edge = stacked
            ? limits.top >= group.bottom && Math.abs(limits.left - metrics.left) < 1
            : limits.top < group.bottom &&
              (narrow ? Math.abs(limits.right - metrics.right) < 1 : Math.abs(limits.left - group.right - gap) < 1);
        const size = bar.width === (narrow ? 72 : 98) && bar.height === 4;
        const circles = Array.from(rings, ring => ring.getBoundingClientRect());
        const ok =
            aligned &&
            edge &&
            size &&
            Math.abs(actions.right - row.getBoundingClientRect().right) < 1 &&
            (circles.length > 0 || indicators?.textContent === noData) &&
            circles.every(box => box.width === 20 && box.height === 20) &&
            row.scrollWidth <= row.clientWidth;
        const name = row.querySelector('strong')?.textContent;
        const ringsSize = circles.map(box => `${box.width} x ${box.height} px`).join(', ') || noData;
        return `${width.toFixed(2)} px | ${name}: ${Math.round(bar.width)} x ${bar.height} px | ${ringsSize} | ${ok ? 'OK' : 'FAIL'}`;
    });
}
