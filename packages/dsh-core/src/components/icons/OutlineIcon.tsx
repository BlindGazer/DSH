export interface OutlineIconProps {
    readonly path: string;
}

export function OutlineIcon({ path }: OutlineIconProps) {
    return (
        <svg
            aria-hidden="true"
            focusable="false"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round">
            <path d={path} />
        </svg>
    );
}
