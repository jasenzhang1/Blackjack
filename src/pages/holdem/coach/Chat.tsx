import { CoachChat } from '../../../holdem/CoachChat';
import { statsContext } from '../../../holdem/coachApi';
import { CoachPage, EmptyState, useCoachData } from './shared';

export default function CoachChatPage() {
  const d = useCoachData();
  return (
    <CoachPage tab="/holdem/coach/chat">
      {d.loading ? null : !d.hands.length ? (
        <EmptyState />
      ) : (
        <div className="panel">
          <CoachChat topic="overview" context={statsContext(d.stats, d.verdicts)} starters={['What should I work on first?', 'Explain my leaks']} />
        </div>
      )}
    </CoachPage>
  );
}
