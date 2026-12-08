import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { StopErrorForm } from './stop-error-form';
import { LogForm } from './log-form';
import { LoopForm } from './loop-form';
import { ExcelTemplateForm } from './excel-template-form';
import { DeclarativeNodeForm } from './plugin-node-form';
import * as api from '@/api';

vi.mock('@/api', async (orig) => ({ ...(await orig<typeof api>()), fetchWorkflowNodes: vi.fn() }));

vi.mock('../../hooks/use-workflow-store', () => ({
  useWorkflowStore: (sel: (s: { workflowId: string | null }) => unknown) => sel({ workflowId: null }),
}));

const action = (data: Record<string, unknown>) => ({ id: 'n1', type: 'action', data: { label: 'n', ...data } }) as never;

describe('node forms follow the chosen language', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('en');
  });

  it('shows French labels, and keeps template examples as written', () => {
    render(<StopErrorForm node={action({ config: {} })} update={vi.fn()} />);
    expect(screen.getByText("Message d'erreur")).toBeInTheDocument();
    expect(screen.getByText('Accepte les modèles : {{ $json.reason }}. Le flux de travail s\'arrête avec cette erreur.')).toBeInTheDocument();
  });

  it('keeps all three log template examples', () => {
    render(<LogForm node={action({ message: '' })} update={vi.fn()} />);
    expect(
      screen.getByText("Modèles : {{ $json.field }}, {{ $items }}, {{ $node('trigger-1').0.json.foo }}. Les valeurs non textuelles sont converties en JSON."),
    ).toBeInTheDocument();
  });

  it('keeps the code tags in the loop note', () => {
    const { container } = render(<LoopForm node={{ id: 'l1', type: 'loop', data: { label: 'l', loopMode: 'items' } } as never} update={vi.fn()} />);
    const codes = [...container.querySelectorAll('code')].map((c) => c.textContent);
    expect(codes).toEqual(['$item', '$index']);
    expect(container.textContent).toContain('Le corps s\'exécute une fois par lot.');
  });

  it('translates the Excel template form', () => {
    render(<ExcelTemplateForm node={action({ config: {} })} update={vi.fn()} />);
    expect(screen.getByText('Téléverser le modèle')).toBeInTheDocument();
    expect(screen.getByText('Cellule de départ')).toBeInTheDocument();
  });

  it('shows a Portuguese log level caption and keeps the stored value', async () => {
    await i18n.changeLanguage('pt');
    render(<LogForm node={action({ message: '', level: 'warn' })} update={vi.fn()} />);
    expect(screen.getByText('aviso')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveTextContent('aviso');
  });

  it('redraws a plugin warning in the new language without a refetch', async () => {
    vi.mocked(api.fetchWorkflowNodes).mockResolvedValue([]);
    render(<DeclarativeNodeForm node={{ id: 'p1', type: 'plugin-node', data: { label: 'p', pluginId: 'gone', nodeId: 'x' } } as never} update={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("Ce nœud de plugin n'est plus installé.")).toBeInTheDocument());
    await act(async () => {
      await i18n.changeLanguage('pt');
    });
    expect(screen.getByText('Este nó de plugin já não está instalado.')).toBeInTheDocument();
    expect(api.fetchWorkflowNodes).toHaveBeenCalledTimes(1);
  });
});
