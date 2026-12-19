interface SelectedModel {
    readonly provider: string;
    readonly model: string;
}
export interface ModelSelectionState {
    readonly current: SelectedModel | null;
    readonly routable: boolean | null;
}
export interface ModelSelectionSource {
    readonly store: {
        getSnapshot(): ModelSelectionState;
        subscribe(listener: () => void): () => void;
    };
    load(): Promise<ModelSelectionState>;
}
export interface ModelDirectories {
    directoryFor(sessionId: string): ModelSelectionSource;
}
