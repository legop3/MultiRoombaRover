import { useEffect, useState } from 'react';
import { useSession } from '../../../core/session/SessionContext.jsx';
import CardFrame from '../../../ui/CardFrame.jsx';

const MODES = [
  { key: 'open', label: 'Open' },
  { key: 'restricted', label: 'Restricted' },
  { key: 'turns', label: 'Turns' },
  { key: 'admin', label: 'Admin' },
  { key: 'lockdown', label: 'Lockdown' },
];

export default function SessionControls() {
  const { session, setMode, setGlobalObjective, setAdminReason } = useSession();
  const currentGoal = session?.globalObjective?.text || '';
  const goalUpdatedAt = session?.globalObjective?.updatedAt || null;
  const [goalDraft, setGoalDraft] = useState(currentGoal);
  const currentReason = session?.adminReason?.text || '';
  const reasonUpdatedAt = session?.adminReason?.updatedAt || null;
  const [reasonDraft, setReasonDraft] = useState(currentReason);
  const currentMode = session?.serverMode ?? session?.mode ?? 'open';

  const handleModeChange = async (event) => {
    const mode = event.target.value;
    try {
      await setMode(mode);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleGoalSave = async () => {
    try {
      await setGlobalObjective(goalDraft);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleGoalClear = async () => {
    try {
      await setGlobalObjective(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReasonSave = async () => {
    try {
      await setAdminReason(reasonDraft);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleReasonClear = async () => {
    try {
      await setAdminReason(null);
    } catch (err) {
      alert(err.message);
    }
  };

  useEffect(() => {
    setGoalDraft(currentGoal);
  }, [currentGoal]);

  useEffect(() => {
    setReasonDraft(currentReason);
  }, [currentReason]);

  return (
    <div className="grid items-start gap-0.5 @2xl:grid-cols-3">
      <CardFrame title="Server access mode" bodyClassName="grid gap-0.5 p-0.5 text-sm">
        <select aria-label="Server access mode" value={currentMode} onChange={handleModeChange} className="field-input">
          {MODES.map(mode => <option key={mode.key} value={mode.key}>{mode.label}</option>)}
        </select>
      </CardFrame>
      <SessionField multiline label="Admin reason" value={reasonDraft} updated={reasonUpdatedAt} change={setReasonDraft} save={handleReasonSave} clear={handleReasonClear} />
      <SessionField label="Global objective" value={goalDraft} updated={goalUpdatedAt} change={setGoalDraft} save={handleGoalSave} clear={handleGoalClear} />
    </div>
  );
}

function SessionField({ label, multiline, value, updated, change, save, clear }) {
  const Input = multiline ? 'textarea' : 'input';
  return <CardFrame title={label} meta={updated ? new Date(updated).toLocaleTimeString() : undefined}
    bodyClassName="flex min-w-0 items-center gap-0.5 p-0.5 text-xs">
    <Input aria-label={label} rows={multiline ? 1 : undefined} className="field-input min-w-0 flex-1" value={value}
      onChange={event => change(event.target.value)} />
    <button className="button-dark" onClick={save}>Save</button>
    <button className="button-danger" onClick={clear}>Clear</button>
  </CardFrame>;
}
