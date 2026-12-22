import { create } from "zustand";

export type Choice = {
  id: string;
  label: string;
  /** Loses work: never focused by default, so a stray Enter cancels instead. */
  danger?: boolean;
};

type Pending = {
  title: string;
  body: string;
  /** The first is the recommended one. Cancel is always offered as well. */
  options: Choice[];
  resolve: (id: string | null) => void;
};

/** The question ChoiceDialog is showing, if any. */
export const useChoiceStore = create<{ pending: Pending | null }>()(() => ({ pending: null }));

/** Ask the user to pick one; resolves to its id, or null if they cancel. */
export function askChoice<T extends string>(
  title: string,
  body: string,
  options: (Choice & { id: T })[],
): Promise<T | null> {
  // A newer question replaces one still waiting, which counts as cancelled.
  useChoiceStore.getState().pending?.resolve(null);
  return new Promise((resolve) => {
    useChoiceStore.setState({
      pending: {
        title,
        body,
        options,
        resolve: (id) => {
          useChoiceStore.setState({ pending: null });
          resolve(id as T | null);
        },
      },
    });
  });
}
