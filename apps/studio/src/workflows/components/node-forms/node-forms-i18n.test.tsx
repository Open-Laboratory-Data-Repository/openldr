import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { StopErrorForm } from './stop-error-form';
import { LogForm } from './log-form';
import { LoopForm } from './loop-form';
import { ExcelTemplateForm } from './excel-template-form';

vi.mock('../../hooks/use-workflow-store', () => ({
  useWorkflowStore: (sel: (s: { workflowId: string | null }) => unknown) => sel({ workflowId: null }),
}));

const action = (data: Record<string, unknown>) => ({ id: 'n1', type: 'action', data: { label: 'n', ...data } }) as never;

describe('node forms follow the chosen language', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(async () => {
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
});
