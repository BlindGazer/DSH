import InfoIcon from '../icons/InfoIcon.tsx';
import type { NotificationProps } from './Notification.tsx';

interface NotificationIconProps {
    readonly kind: NotificationProps['severity'] | 'copy' | 'next';
}

export function NotificationIcon({ kind }: NotificationIconProps) {
    if (kind === 'info') return <InfoIcon width={18} height={18} />;
    const size = kind === 'copy' || kind === 'next' ? 16 : 18;
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round">
            {kind === 'success' && <path d="m5 12 4 4L19 6" />}
            {kind === 'warning' && <path d="M12 3 2 21h20ZM12 10v4m0 3v.1" />}
            {kind === 'error' && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6m0 3v.1" />
                </>
            )}
            {kind === 'copy' && (
                <>
                    <rect x="8" y="8" width="12" height="13" rx="2" />
                    <path d="M4 16V5a2 2 0 0 1 2-2h10" />
                </>
            )}
            {kind === 'next' && <path d="m9 6 6 6-6 6" />}
        </svg>
    );
}
