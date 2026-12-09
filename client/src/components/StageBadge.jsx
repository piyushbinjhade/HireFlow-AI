function StageBadge({ stage }) {
  const variant = stage.toLowerCase().replace(/[^a-z0-9]+/g, '-')

  return <span className={`stage-badge stage-${variant}`}>{stage}</span>
}

export default StageBadge
