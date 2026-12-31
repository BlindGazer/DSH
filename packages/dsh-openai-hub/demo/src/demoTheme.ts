import { type DshThemeDefinition, darkThemeTokens } from '@kalex/dsh-core';

export const ocean: DshThemeDefinition = {
    id: 'ocean',
    baseMode: 'dark',
    tokens: { ...darkThemeTokens, bgModal: '#133748', surface: '#102937', elevated: '#0c202b' }
};
