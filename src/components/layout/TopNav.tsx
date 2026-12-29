import { useEffect, useRef, type ReactNode } from 'react';
import SettingsMenu from './SettingsMenu';
import './TopNav.css';

export type Tab = 'studio' | 'hub' | 'solved' | 'chapters' | 'music' | 'design';

interface TopNavProps {
  tab: Tab;
  setTab: (t: Tab) => void;
  userName: string;
  onLogout: () => void;
  actions?: ReactNode;
}

export default function TopNav({ tab, setTab, userName, onLogout, actions }: TopNavProps) {
  const tabsRef = useRef<HTMLElement>(null);

  // 좁은 화면에서 탭 줄이 가로로 밀려 있으면 지금 탭이 보이게 한다 (다 들어가면 아무 일 없음).
  useEffect(() => {
    const nav = tabsRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    nav.querySelector('button.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  const otherSide = tab === 'design' ? '게임 제작으로' : '디자인으로';
  const switchSide = () => setTab(tab === 'design' ? 'hub' : 'design');

  return (
    <header className="topnav">
      <div className="topnav-brand">
        <div className="topnav-logo"><span>❄</span></div>
        <div className="topnav-name">Snowmen <span>Studio</span></div>
      </div>

      <nav className="topnav-tabs" ref={tabsRef}>
        {tab === 'design' ? (
          <button className="active">디자인 작업</button>
        ) : (
          <>
            <button className={tab === 'hub' ? 'active' : ''} onClick={() => setTab('hub')}>맵 허브</button>
            <button className={tab === 'solved' ? 'active' : ''} onClick={() => setTab('solved')}>푼 맵 현황</button>
            <button className={tab === 'studio' ? 'active' : ''} onClick={() => setTab('studio')}>맵 제작</button>
            <button className={tab === 'chapters' ? 'active' : ''} onClick={() => setTab('chapters')}>챕터 구성</button>
            <button className={tab === 'music' ? 'active' : ''} onClick={() => setTab('music')}>챕터 음악</button>
          </>
        )}
      </nav>

      <div className="topnav-user">
        {actions}
        <button className="btn btn-ghost btn-sm topnav-wide-only" onClick={switchSide}>{otherSide}</button>
        <SettingsMenu>
          {/* 좁은 화면에서는 위 줄에 자리가 없어 이 메뉴로 옮긴다 (TopNav.css). */}
          <div className="topnav-settings-more">
            <button type="button" onClick={switchSide}>{otherSide}</button>
            <button type="button" onClick={onLogout}>로그아웃 <span>{userName}</span></button>
          </div>
        </SettingsMenu>
        <span className="topnav-username">👤 {userName}</span>
        <button className="btn btn-ghost btn-sm topnav-wide-only" onClick={onLogout}>로그아웃</button>
      </div>
    </header>
  );
}
