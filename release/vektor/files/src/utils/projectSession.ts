export const DEFAULT_PROJECT = 'tmf-panama';

export function sessionProject(search: string) {
  const requested = new URLSearchParams(search).get('workspace');
  return requested === null ? DEFAULT_PROJECT : requested;
}

export function pendingFleetKey(project: string, user: string) {
  // Preserve existing Panamá drafts when the project selector is introduced.
  return project === DEFAULT_PROJECT ? 'vektor-free-pending:' + user
    : 'vektor-project-pending:' + JSON.stringify([project, user]);
}

export function openProject(project: string) {
  const target = new URL(window.location.href);
  target.search = '';
  target.searchParams.set('workspace', project);
  target.hash = '';
  window.location.assign(target.href);
}
