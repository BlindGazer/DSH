// RC1 предоставляет только эти четыре модуля. Помощник компилятора включаем в клиент, но не сам React.
export const reactExternals = Object.freeze(['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime']);

const dshClientExternals = Object.freeze([
    ...reactExternals,
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-plugin-manager',
    '@deepseek-ai/dsh-client-ui-renderer',
    '@deepseek-ai/dsh-client-ui-settings-models',
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-slots'
]);

export function getDshClientExternals(additional: readonly (string | RegExp)[] = []) {
    return [...dshClientExternals, ...additional];
}
