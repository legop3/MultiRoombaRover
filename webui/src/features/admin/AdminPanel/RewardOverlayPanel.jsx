import CardFrame from '../../../ui/CardFrame.jsx';

export default function RewardOverlayPanel() {
  const handleTestRewardOverlay = async () => {
    window.dispatchEvent(
      new CustomEvent('buttonBox:rewardRunLocalTest', {
        detail: {
          rewardName: 'Admin Mode',
          count: 1000,
          goal: 1000,
        },
      }),
    );
  };

  return (
    <CardFrame title="Reward overlay" bodyClassName="p-0.5 text-xs">
      <button className="button-dark" onClick={handleTestRewardOverlay}>Test reward popup</button>
    </CardFrame>
  );
}
