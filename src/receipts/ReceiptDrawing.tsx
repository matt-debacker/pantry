/** What the drawn receipt says, with each line's price. */
const LINES = [
  ['WHL MLK 2L', '2.49'],
  ['EGGS LRG 12CT', '3.79'],
  ['CHED BLK 250G', '3.29'],
  ['CHKN THGH BNLS', '6.42'],
  ['  0.812 KG @ 7.90/KG', ''],
  ['CARROTS 1KG', '1.29'],
  ['SRDGH LOAF', '3.99'],
  ['SPAGHETTI 500G', '1.19'],
  ['SPAGHETTI 500G', '1.19'],
  ['CHPD TOM 400G', '3.96'],
  ['  4 @ 0.99', ''],
  ['OLV OIL 500ML', '7.49'],
  ['PEAS FRZN 750G', '2.79'],
  ['ORG GRN 142G', '3.49'],
  ['    CHP 150G', '2.99'],
  ['DISH SOAP', '2.29'],
  ['CARRIER BAG', '0.10'],
]

/** A drawing of a well-framed photo: a whole receipt, flat, with a little table around it. */
export function ReceiptDrawing() {
  return (
    <div className="cookbook-page" aria-hidden="true">
      <svg viewBox="0 0 350 500" preserveAspectRatio="xMidYMin slice">
        <rect width="350" height="520" fill="#8a6a4c" />
        <path d="M0 90h350M0 260h350M0 430h350" stroke="#77593e" strokeWidth="3" />
        <g transform="rotate(-1 175 250)">
          <path
            d="M56 26l10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8 10 -8 10 8V484H56z"
            fill="#fffefa"
          />
          <g
            fill="#2b2620"
            fontFamily="ui-monospace, Menlo, Consolas, monospace"
            fontSize="13"
            style={{ whiteSpace: 'pre' }}
          >
            <text x="176" y="58" textAnchor="middle" fontSize="18" fontWeight="700">
              CORNER MARKET
            </text>
            <text x="176" y="78" textAnchor="middle" fontSize="12">
              27/12/2026 10:42
            </text>
            {LINES.map(([item, price], i) => (
              <g key={i} transform={`translate(0 ${112 + 20 * i})`}>
                <text x="72">{item}</text>
                <text x="278" textAnchor="end">
                  {price}
                </text>
              </g>
            ))}
            <text x="72" y="466" fontWeight="700">
              TOTAL
            </text>
            <text x="278" y="466" textAnchor="end" fontWeight="700">
              46.76
            </text>
          </g>
          <path d="M72 90h206M72 444h206" stroke="#2b2620" strokeDasharray="4 4" />
        </g>
      </svg>
    </div>
  )
}
