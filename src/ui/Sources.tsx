/** Where the numbers come from. Opened from the "Sources" link in the header. */
export function Sources({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal sources" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Sources</h2>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <p>
          The CPR targets, ratios, breathing rates, drug doses and shock energies follow the American Heart
          Association (AHA) Guidelines for CPR and Emergency Cardiovascular Care:
        </p>
        <ul>
          <li>
            <a href="https://professional.heart.org/en/science-news/2025-aha-guidelines-for-cpr-and-ecc" target="_blank" rel="noreferrer">
              2025 AHA Guidelines for CPR and ECC (overview)
            </a>
          </li>
          <li>
            <a href="https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/adult-basic-life-support-" target="_blank" rel="noreferrer">
              Adult Basic Life Support
            </a>
          </li>
          <li>
            <a href="https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/pediatric-basic-life-support" target="_blank" rel="noreferrer">
              Pediatric Basic Life Support
            </a>
          </li>
          <li>
            <a href="https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/executive-summary" target="_blank" rel="noreferrer">
              All guideline parts (including adult and pediatric advanced life support)
            </a>
          </li>
        </ul>
        <p>
          <b>Estimated for teaching, not from a published source:</b> how the simulated patient responds over time
          (oxygen levels, EtCO2 during CPR, whether a shock works, when the pulse comes back, how fast naloxone works),
          the breath volume ranges in mL, and the cut-offs for when breaths count as too fast. These are tuned to feel
          realistic in class and do not predict a real patient.
        </p>
        <p className="muted small">Training use only. Not a medical device. Always follow your own course materials and local protocols.</p>
      </div>
    </div>
  )
}
