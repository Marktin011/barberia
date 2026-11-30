'use client';
import { useActionState } from 'react';
import { signInAction, type LoginState } from '@/app/login/actions';
import { SubmitButton } from '@/components/ui/submit-button';

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<LoginState, FormData>(signInAction, {});
  return (
    <form action={action} className="mt-8 space-y-5">
      <input type="hidden" name="next" value={next} />
      <label className="block"><span className="label">Correo electrónico</span>
        <input name="email" type="email" autoComplete="username" required className="field" />
      </label>
      <label className="block"><span className="label">Contraseña</span>
        <input name="password" type="password" autoComplete="current-password" required className="field" />
      </label>
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      <SubmitButton className="w-full py-3" pendingText="Entrando…">Entrar</SubmitButton>
    </form>
  );
}
