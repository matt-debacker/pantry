/** A drawing of a well-framed photo: a whole cookbook page, flat, with a little table around it. */
export function CookbookPage() {
  return (
    <div className="cookbook-page" aria-hidden="true">
      <svg viewBox="0 0 350 500" preserveAspectRatio="xMidYMin slice">
        <rect width="350" height="500" fill="#8a6a4c" />
        <path d="M0 90h350M0 260h350M0 430h350" stroke="#77593e" strokeWidth="3" />
        <g transform="rotate(-1.5 175 250)">
          <rect x="20" y="22" width="318" height="470" fill="#5f4630" />
          <rect x="14" y="14" width="318" height="470" fill="#fffdf6" />
          <rect x="14" y="14" width="16" height="470" fill="#ece5d6" />
          <text x="42" y="62" fontSize="27" fontWeight="700" fill="#2b2620">
            Banana pancakes
          </text>
          <path
            d="M42 178h130M42 199h112M42 220h84M42 241h90M42 262h136M42 283h122M42 338h230M42 357h170M42 383h240M42 402h178M42 428h220M42 447h204"
            stroke="#8d867a"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path d="M42 312h270" stroke="#cbbfa8" />
          <ellipse cx="256" cy="131" rx="58" ry="15" fill="#d9dfe2" />
          <ellipse cx="256" cy="126" rx="43" ry="11" fill="#b8762f" />
          <ellipse cx="256" cy="117" rx="43" ry="11" fill="#d99a4e" />
          <ellipse cx="256" cy="108" rx="43" ry="11" fill="#b8762f" />
          <ellipse cx="256" cy="104" rx="43" ry="11" fill="#e8b56c" />
          <rect x="248" y="95" width="16" height="9" rx="2" fill="#fbe58d" />
        </g>
      </svg>
    </div>
  )
}
