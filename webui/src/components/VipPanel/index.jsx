// Vip Panel
// Purpose: Defines the Vip Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useMemo, useState } from 'react';
import { useControlSelector } from '../../controls/index.js';
import { useSessionActions, useSessionSelector } from '../../context/SessionContext.jsx';
import { useSettingsNamespace } from '../../settings/index.js';
import { COOKIE_KEY_REGEX, flowWrapClass } from '../vip/constants.js';
import RoverMic from '../vip/RoverMic/index.jsx';
import RoverAudioFile from '../vip/RoverAudioFile.jsx';
import VipMidiBeeperCard from '../vip/VipMidiBeeperCard/index.jsx';
import VipVerificationCard from '../vip/VipVerificationCard.jsx';
import VipIdentityCard from '../vip/VipIdentityCard.jsx';
import VipPrivateRoverAccessCard from '../vip/VipPrivateRoverAccessCard.jsx';
import VipProfileImageCard from '../vip/VipProfileImageCard.jsx';
import VipRoverLearningCard from '../vip/VipRoverLearningCard.jsx';

export default function VipPanel() {
  const session = useSessionSelector((state) => state.session);
  const {
    identifySession,
    requestVerification,
    requestPrivateRoverAccess,
  } = useSessionActions();
  const { value: identity, save: saveIdentity } = useSettingsNamespace('identity', { cookieUserId: '' });
  const { value: profile } = useSettingsNamespace('profile', { nickname: '' });

  const currentStoredKey = useMemo(() => (identity?.cookieUserId || '').trim(), [identity?.cookieUserId]);
  const nickname = (profile?.nickname || '').trim();
  const isVerified = Boolean(session?.isVerified);
  const pendingRequestId = session?.verification?.pendingRequestId || null;
  const requestablePrivateRovers = session?.privateRoverAccess?.requestableRovers || [];
  const pendingPrivateRoverRequests = session?.privateRoverAccess?.pendingRequests || [];
  const ownRoverId = String(session?.assignment?.roverId || '').trim();
  const isAdmin = session?.role === 'admin' || session?.role === 'lockdown';
  const [selectedRover, setSelectedRover] = useState(null);
  const speakerRovers = (session?.roster || []).filter(rover => rover.media?.audioPlayback?.enabled);
  const targetRover = selectedRover ?? ownRoverId;
  const audioRoverId = isAdmin
    ? speakerRovers.find(rover => rover.id === targetRover)?.id || ''
    : ownRoverId;
  const touchRoverId = useControlSelector(control => control.state.mic?.lastTouchRoverId);
  const touchRequest = useControlSelector(control => control.state.mic?.touchRequest ?? 0);
  const [ignoredTouchRequest, setIgnoredTouchRequest] = useState(touchRequest);
  const touchTarget = touchRequest !== ignoredTouchRequest && touchRoverId === ownRoverId;
  const micRoverId = touchTarget ? touchRoverId : audioRoverId;
  const [message, setMessage] = useState('');

  const applyIdentityKey = async (nextRaw) => {
    const next = String(nextRaw || '').trim().toLowerCase();
    if (!next) {
      throw new Error('Identity key required.');
    }
    if (!COOKIE_KEY_REGEX.test(next)) {
      throw new Error('Identity key must match format: cu_ + 32 lowercase hex chars.');
    }
    saveIdentity((current) => ({ ...(current || {}), cookieUserId: next }));
    await identifySession({ cookieUserId: next, nickname });
    return next;
  };

  // VipPanel owns its outer grid rather than placing it inside one CardFrame,
  // so it establishes its own query boundary for the same width-aware behavior.
  return (
    <section className="@container space-y-2 text-base">
      <div className="grid grid-cols-1 gap-2 @[32rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)]">
        {(isVerified || isAdmin) && (
          <div className="space-y-2 @[32rem]:col-span-2">
            {isAdmin && (
              <label className="grid gap-0.5 text-sm">
                <span>Rover audio</span>
                <select className="field-input" value={audioRoverId}
                  onChange={event => {
                    setIgnoredTouchRequest(touchRequest);
                    setSelectedRover(event.target.value);
                  }}>
                  <option value="">Select a rover</option>
                  {speakerRovers.map(rover => (
                    <option key={rover.id} value={rover.id}>{rover.name || rover.id}</option>
                  ))}
                </select>
              </label>
            )}
            <RoverMic key={`mic-${micRoverId}`} roverId={micRoverId} warmOnMount={touchTarget} allowOpenMic={micRoverId === audioRoverId} />
            <RoverAudioFile key={`file-${audioRoverId}`} roverId={audioRoverId} />
          </div>
        )}
        {!isVerified ? (
          <div className="@[32rem]:col-span-2">
            <VipVerificationCard
              pendingRequestId={pendingRequestId}
              currentStoredKey={currentStoredKey}
              nickname={nickname}
              requestVerification={requestVerification}
              applyIdentityKey={applyIdentityKey}
              onMessage={setMessage}
              fullWidth
            />
          </div>
        ) : null}

        <div className="@[32rem]:col-span-2">
          {isVerified ? (
            <div className="space-y-2">
              <VipRoverLearningCard />
              <VipMidiBeeperCard />
            </div>
          ) : (
            <section className="surface h-full">
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400">
                Verify your account to unlock VIP features.
              </div>
            </section>
          )}
        </div>

        <div className="@[32rem]:col-span-2">
          <VipPrivateRoverAccessCard
            requestableRovers={requestablePrivateRovers}
            pendingRequests={pendingPrivateRoverRequests}
            requestPrivateRoverAccess={requestPrivateRoverAccess}
            onMessage={setMessage}
            fullWidth
          />
        </div>

        <div className="@[32rem]:col-span-2">
          <VipIdentityCard
            currentStoredKey={currentStoredKey}
            applyIdentityKey={applyIdentityKey}
            onMessage={setMessage}
            fullWidth
          />
        </div>

        <div className="@[32rem]:col-span-2">
          <VipProfileImageCard
            isVerified={isVerified}
            onMessage={setMessage}
            fullWidth
          />
        </div>
      </div>

      {message ? (
        <div className={flowWrapClass}>
          <p className="text-xs text-slate-400 text-center">{message}</p>
        </div>
      ) : null}
    </section>
  );
}
