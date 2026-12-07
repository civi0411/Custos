import React from 'react';
import { CreateTaskModal } from '@/components/tasks/CreateTaskModal';
import type { ExecutionWorkspace, Task, CreateTaskParams } from '@/types/domain';
import type { Session } from '@/types';

export interface CreateTaskPrefill {
  title?: string;
  description?: string;
  workspaceId?: string;
  sessionId?: string;
  packId?: 'code' | 'research' | 'quant' | 'copilot';
}

interface ShellModalsProps {
  isGlobalCreateTaskOpen: boolean;
  onCloseCreateTask: () => void;
  createTaskPrefill: CreateTaskPrefill;
  createTask: (params: CreateTaskParams) => Promise<Task>;
  setProjectData: React.Dispatch<React.SetStateAction<Record<string, Session[]>>>;
  onShowToast?: (msg: string) => void;
  onSelectTask: (id: string) => void;
  onChangeSidebarView: (view: 'chats' | 'tasks') => void;
  workspaces: ExecutionWorkspace[];
  activeWorkspaceId?: string;
}

export const ShellModals: React.FC<ShellModalsProps> = ({
  isGlobalCreateTaskOpen,
  onCloseCreateTask,
  createTaskPrefill,
  createTask,
  setProjectData,
  onShowToast,
  onSelectTask,
  onChangeSidebarView,
  workspaces,
  activeWorkspaceId,
}) => {
  return (
    <CreateTaskModal
      isOpen={isGlobalCreateTaskOpen}
      onClose={onCloseCreateTask}
      onSubmit={async (params) => {
        const created = await createTask(params);
        if (createTaskPrefill.sessionId) {
          setProjectData((prev) => {
            const next = { ...prev };
            for (const p of Object.keys(next)) {
              next[p] = next[p].map((s) =>
                s.id === createTaskPrefill.sessionId
                  ? { ...s, taskId: created.id, task_id: created.id }
                  : s
              );
            }
            return next;
          });
          onShowToast?.(`Task "${created.title}" created from conversation`);
        }
        onSelectTask(created.id);
        onChangeSidebarView('tasks');
        onCloseCreateTask();
      }}
      workspaces={workspaces}
      currentWorkspaceId={createTaskPrefill.workspaceId || activeWorkspaceId}
      initialTitle={createTaskPrefill.title}
      initialDescription={createTaskPrefill.description}
      initialWorkspaceId={createTaskPrefill.workspaceId || activeWorkspaceId}
      initialSessionId={createTaskPrefill.sessionId}
      initialPackId={createTaskPrefill.packId}
    />
  );
};
