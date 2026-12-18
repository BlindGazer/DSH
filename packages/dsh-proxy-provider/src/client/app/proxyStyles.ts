import proxyStyles from './proxyStyles.module.scss';

export function proxyClasses(...classNames: string[]): string {
    return classNames.map(className => proxyStyles[className]).join(' ');
}
