import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import * as nav from '../../lib/nav';
import { saveWorkspace, workspaceHome, workspaceOfPath, type Workspace } from '../../lib/workspace';
import './LoginScreen.css';

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

export default function LoginScreen() {
  const { signIn, signUp, lastUsername, configured } = useAuth();
  const [workspace, setWorkspace] = useState<Workspace>(() => workspaceOfPath(window.location.pathname));
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState(lastUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('아이디와 비밀번호를 입력하세요.');
      return;
    }
    if (mode === 'signup' && !name.trim()) {
      setError('이름을 입력하세요.');
      return;
    }
    setBusy(true);
    setShowPassword(false);
    // 맵 주소로 들어와 게임 제작을 고른 사람은 그 맵으로 그대로 간다.
    saveWorkspace(workspace);
    if (workspace !== workspaceOfPath(window.location.pathname)) nav.go(workspaceHome(workspace), { replace: true });
    try {
      if (mode === 'login') await signIn(username, password);
      else await signUp(username, password, name);
    } catch (err) {
      setError(err instanceof Error ? err.message : '오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <span className="login-logo">⛄</span>
          <h1>Snowmen Studio</h1>
          <p>게임 제작 · 디자인 작업</p>
        </div>

        <div className="login-tabs" role="group" aria-label="작업 공간">
          <button className={workspace === 'game' ? 'active' : ''} aria-pressed={workspace === 'game'} onClick={() => setWorkspace('game')} type="button">
            게임 제작
          </button>
          <button className={workspace === 'design' ? 'active' : ''} aria-pressed={workspace === 'design'} onClick={() => setWorkspace('design')} type="button">
            디자인
          </button>
        </div>

        {!configured && (
          <div className="login-warn">
            Supabase가 아직 설정되지 않았습니다. <code>.env</code> 파일에 URL과 anon key를 입력한 뒤
            다시 시작하세요. (자세한 내용은 <code>DEPLOY.md</code>)
          </div>
        )}

        <div className="login-tabs">
          <button
            className={mode === 'login' ? 'active' : ''}
            onClick={() => { setMode('login'); setError(null); }}
            type="button"
          >
            로그인
          </button>
          <button
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => { setMode('signup'); setError(null); }}
            type="button"
          >
            회원가입
          </button>
        </div>

        <form className="login-form" onSubmit={submit} autoComplete="on">
          <label className="field-label">
            아이디
            <input
              className="field-input"
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={busy || !configured}
              placeholder="아이디"
            />
          </label>
          {mode === 'signup' && (
            <label className="field-label">
              이름
              <input
                className="field-input"
                name="name"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy || !configured}
                placeholder="표시될 이름"
              />
            </label>
          )}
          <div className="field-label">
            <label htmlFor="login-password">비밀번호</label>
            <div className="login-password">
              <input
                id="login-password"
                className="field-input"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                autoCapitalize="none"
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy || !configured}
                placeholder="비밀번호 (6자 이상)"
              />
              <button
                className="login-password-toggle"
                type="button"
                aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                title={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                onMouseDown={(e) => e.preventDefault()}   // 입력 칸의 커서를 그대로 둔다
                onClick={() => setShowPassword((v) => !v)}
                disabled={busy || !configured}
              >
                <EyeIcon off={showPassword} />
              </button>
            </div>
          </div>

          {error && <div className="login-error">{error}</div>}

          <button className="btn btn-primary login-submit" type="submit" disabled={busy || !configured}>
            {busy ? '처리 중…' : mode === 'login' ? '로그인' : '가입 신청하기'}
          </button>
        </form>

        <p className="login-hint">
          {mode === 'login'
            ? '계정이 없나요? 위 회원가입 탭에서 가입을 신청하세요. 승인 후 사용할 수 있습니다.'
            : '팀 내부용입니다. 가입을 신청하면 김정훈 님이 승인한 뒤 사용할 수 있습니다.'}
        </p>
      </div>
    </div>
  );
}
