// Compatibility shim: Claude Code hooks registered before the TypeScript migration call this file.
// New registrations should call hooks/office-event.ts directly (Node 22.18+ runs it without a build step).
import './office-event.ts';
