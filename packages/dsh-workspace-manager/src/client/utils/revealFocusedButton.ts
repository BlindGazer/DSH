// Браузер при фокусировке не учитывает перекрытие фиксированным уведомлением.
export function revealFocusedButton(button: HTMLButtonElement) {
    const { left, top, width, height } = button.getBoundingClientRect();
    const covered = [0.1, 0.5, 0.9].some(fraction => {
        const hit = button.ownerDocument.elementFromPoint?.(left + width / 2, top + height * fraction);
        return hit && !button.contains(hit);
    });
    if (covered) button.scrollIntoView({ block: 'center', inline: 'nearest' });
}
