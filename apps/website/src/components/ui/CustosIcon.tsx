import React from 'react';
import {
  Activity,
  ArrowRight,
  AtSign,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Brain,
  CalendarClock,
  CheckCircle2,
  Code2,
  Compass,
  Cpu,
  Database,
  Eye,
  Feather,
  FileDiff,
  FileSearch,
  FileText,
  FolderKanban,
  GitBranch,
  GitMerge,
  HardDrive,
  Inbox,
  KeyRound,
  Layers,
  LineChart,
  Lock,
  MessageSquare,
  Network,
  Power,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Terminal,
  Trophy,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';

interface CustosIconProps {
  iconKey: string;
  className?: string;
}

export const CustosIcon: React.FC<CustosIconProps> = ({
  iconKey,
  className = 'size-4',
}) => {
  const key = iconKey.trim().toLowerCase();

  switch (key) {
    case 'inbox':
    case 'mail':
    case 'outbox':
      return <Inbox className={className} aria-hidden="true" />;
    case 'brain':
    case 'memory':
      return <Brain className={className} aria-hidden="true" />;
    case 'calendar':
    case 'calendar-clock':
    case 'clock':
    case 'routines':
    case 'schedule':
      return <CalendarClock className={className} aria-hidden="true" />;
    case 'git-branch':
    case 'branch':
    case 'worktree':
      return <GitBranch className={className} aria-hidden="true" />;
    case 'git-merge':
    case 'merge':
      return <GitMerge className={className} aria-hidden="true" />;
    case 'trophy':
    case 'race':
      return <Trophy className={className} aria-hidden="true" />;
    case 'file-diff':
    case 'diff':
      return <FileDiff className={className} aria-hidden="true" />;
    case 'book-marked':
    case 'bookmark':
    case 'citations':
    case 'citation':
      return <BookMarked className={className} aria-hidden="true" />;
    case 'book-open':
    case 'book':
    case 'reading':
      return <BookOpen className={className} aria-hidden="true" />;
    case 'terminal':
    case 'console':
    case 'notebook':
      return <Terminal className={className} aria-hidden="true" />;
    case 'code':
    case 'code-2':
      return <Code2 className={className} aria-hidden="true" />;
    case 'line-chart':
    case 'chart':
    case 'backtest':
      return <LineChart className={className} aria-hidden="true" />;
    case 'bar-chart':
    case 'bar-chart-3':
    case 'metrics':
      return <BarChart3 className={className} aria-hidden="true" />;
    case 'activity':
    case 'pulse':
      return <Activity className={className} aria-hidden="true" />;
    case 'shield-alert':
    case 'risk':
    case 'alert':
      return <ShieldAlert className={className} aria-hidden="true" />;
    case 'shield':
    case 'shield-check':
    case 'check-shield':
    case 'safety':
    case 'guard':
    case 'approval':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'arrow-right':
      return <ArrowRight className={className} aria-hidden="true" />;
    case 'power':
    case 'killswitch':
    case 'pause':
      return <Power className={className} aria-hidden="true" />;
    case 'network':
    case 'plan':
    case 'boss':
    case 'delegation':
      return <Network className={className} aria-hidden="true" />;
    case 'at-sign':
    case 'mention':
      return <AtSign className={className} aria-hidden="true" />;
    case 'qr-code':
    case 'qr':
      return <QrCode className={className} aria-hidden="true" />;
    case 'smartphone':
    case 'mobile':
    case 'phone':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'lock':
    case 'privacy':
    case 'encrypted':
      return <Lock className={className} aria-hidden="true" />;
    case 'key':
    case 'keychain':
      return <KeyRound className={className} aria-hidden="true" />;
    case 'cpu':
    case 'compute':
      return <Cpu className={className} aria-hidden="true" />;
    case 'hard-drive':
    case 'drive':
    case 'local':
    case 'storage':
      return <HardDrive className={className} aria-hidden="true" />;
    case 'database':
    case 'sqlite':
    case 'data':
      return <Database className={className} aria-hidden="true" />;
    case 'feather':
    case 'lightweight':
      return <Feather className={className} aria-hidden="true" />;
    case 'layers':
    case 'stack':
    case 'board':
      return <Layers className={className} aria-hidden="true" />;
    case 'check':
    case 'check-circle':
    case 'verified':
      return <CheckCircle2 className={className} aria-hidden="true" />;
    case 'search':
    case 'scout':
      return <Search className={className} aria-hidden="true" />;
    case 'file-search':
    case 'audit':
      return <FileSearch className={className} aria-hidden="true" />;
    case 'file-text':
    case 'markdown':
    case 'doc':
    case 'notes':
      return <FileText className={className} aria-hidden="true" />;
    case 'folder':
    case 'folder-kanban':
    case 'topic':
    case 'project':
      return <FolderKanban className={className} aria-hidden="true" />;
    case 'users':
    case 'team':
    case 'room':
      return <Users className={className} aria-hidden="true" />;
    case 'message-square':
    case 'chat':
      return <MessageSquare className={className} aria-hidden="true" />;
    case 'sliders':
    case 'controls':
      return <SlidersHorizontal className={className} aria-hidden="true" />;
    case 'eye':
    case 'preview':
      return <Eye className={className} aria-hidden="true" />;
    case 'bell':
    case 'notification':
      return <Bell className={className} aria-hidden="true" />;
    case 'compass':
    case 'explore':
      return <Compass className={className} aria-hidden="true" />;
    case 'wrench':
    case 'tools':
      return <Wrench className={className} aria-hidden="true" />;
    case 'zap':
    case 'fast':
      return <Zap className={className} aria-hidden="true" />;
    default:
      return <Sparkles className={className} aria-hidden="true" />;
  }
};
