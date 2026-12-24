/** A ilustração da capa: uma sala à noite, uma escada, dois celulares. */
const phone = (x, y, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -1 : 1} 1)"><rect x="-6" y="-14" width="13" height="27" rx="3" fill="#0a0820"/><circle cx="7" cy="-7" r="2.600" fill="#fff"/></g>`;
export const art = `<svg viewBox="0 0 900 640" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Duas pessoas em uma sala apontando celulares uma para a outra">
<defs>
<linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3431c9"/><stop offset=".55" stop-color="#241f8a"/><stop offset="1" stop-color="#17125a"/></linearGradient>
<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1768"/><stop offset="1" stop-color="#0c0a2b"/></linearGradient>
<linearGradient id="lt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd24a" stop-opacity=".55"/><stop offset="1" stop-color="#ffd24a" stop-opacity="0"/></linearGradient>
<radialGradient id="fl"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#ffd24a"/><stop offset="1" stop-color="#ff7a2f" stop-opacity="0"/></radialGradient>
<linearGradient id="b1" gradientUnits="userSpaceOnUse" x1="300" y1="400" x2="650" y2="150"><stop offset="0" stop-color="#7f86ff"/><stop offset="1" stop-color="#fff"/></linearGradient>
</defs>
<rect width="900" height="640" fill="url(#w)"/>
<rect y="500" width="900" height="140" fill="url(#f)"/>
<!-- janela -->
<g><rect x="70" y="70" width="190" height="210" fill="#0c0a2b"/><circle cx="205" cy="130" r="25" fill="#fff3cf"/><circle cx="195" cy="124" r="23" fill="#0c0a2b"/>
<path d="M70 280v-62h28v-26h34v40h30v-58h38v70h26v-28h34v64z" fill="#1b176b"/><path d="M108 206h6v7h-6zm12 14h6v7h-6zm54-28h6v7h-6zm12 15h6v7h-6zm42 26h6v7h-6z" fill="#ffd24a"/>
<path d="M165 70v210M70 175h190" stroke="#4c49e6" stroke-width="7"/><rect x="70" y="70" width="190" height="210" fill="none" stroke="#4c49e6" stroke-width="10"/></g>
<!-- escada -->
<path d="M900 640V215H705v44h-44v44h-44v44h-44v44h-44v44h-44v44h-44v44h-44v44h-44v61z" fill="#0f0c3b"/>
<path d="M900 215H705v44h-44v44h-44v44h-44v44h-44v44h-44v44h-44v44h-44v44" fill="none" stroke="#6c69ff" stroke-width="7"/>
<path d="M440 440L712 146H900" fill="none" stroke="#a9a7ff" stroke-width="6"/><path d="M446 442l268-290h186v63H705L441 479z" fill="#8f8dff" opacity=".17"/>
<path d="M463 415v60M551 320v68M639 226v74M720 148v64" stroke="#a9a7ff" stroke-width="5"/>
<!-- luminária -->
<path d="M400 0v92" stroke="#0c0a2b" stroke-width="5"/><path d="M362 128q6-38 38-38t38 38z" fill="#0c0a2b"/><path d="M366 128h68l110 372H250z" fill="url(#lt)"/><ellipse cx="400" cy="128" rx="35" ry="6" fill="#ffe9a6"/>
<!-- tiros -->
<path d="M272 377L664 150" stroke="url(#b1)" stroke-width="7" stroke-linecap="round"/><path d="M300 361L560 210" stroke="#fff" stroke-width="2.500"/>
<path d="M655 176L345 322" stroke="#ff2f4e" stroke-width="6" stroke-linecap="round" stroke-dasharray="86 34"/>
<circle cx="664" cy="160" r="46" fill="url(#fl)"/><circle cx="270" cy="378" r="42" fill="url(#fl)"/>
<!-- ela, no alto da escada -->
<g><path d="M742 214l4-66 40-4 12 70h-20l-12-42-6 42z" fill="#5a78c9"/><path d="M737 76q24-16 46 0l8 74h-52z" fill="#ffd24a"/>
<path d="M748 92q-34 34-58 42l-10-9q24-18 44-46z" fill="#c98658"/><path d="M776 92q-22 44-78 54l-6-11q42-12 60-46z" fill="#d89766"/>
<circle cx="757" cy="48" r="22" fill="#d89766"/><path d="M734 44q2-26 26-25 24 1 22 32-3 18-13 21 5-20-7-30-14 5-28 2z" fill="#1a0f2e"/><circle cx="779" cy="20" r="12" fill="#1a0f2e"/>${phone(683, 134, true)}</g>
<!-- ele, atrás do sofá -->
<g><path d="M118 520q-6-104 34-124h52q34 16 30 124z" fill="#ff2f4e"/>
<path d="M164 420q46 2 82-28l9 11q-32 42-84 44z" fill="#a86a45"/><path d="M196 414q34-4 54-30l10 9q-18 38-56 44z" fill="#bd7b53"/>
<circle cx="184" cy="362" r="25" fill="#bd7b53"/><path d="M158 362q-4-32 28-33 26 1 24 22-22 3-34-3-3 10-6 22z" fill="#120b26"/><path d="M196 384q-14 8-24-2l3 9q12 7 20 0z" fill="#120b26"/>${phone(258, 385)}</g>
<!-- sofá -->
<path d="M34 470q0-20 20-20h270q20 0 20 20v104H34z" fill="#e6e3ff"/><path d="M8 506q0-20 20-20t20 20v84H8zM330 506q0-20 20-20t20 20v84h-40z" fill="#fff"/><path d="M48 536h282v50H48z" fill="#c9c5fa"/><path d="M189 452v84M189 536v50" stroke="#aca7ef" stroke-width="4"/><path d="M22 590h10v16H22zM344 590h10v16h-10z" fill="#0c0a2b"/>
<path d="M78 462l54-8 10 50-54 10z" fill="#2f35ff"/>
<!-- triciclo -->
<g fill="none" stroke="#ff8fa0" stroke-width="6" stroke-linecap="round"><circle cx="440" cy="596" r="21"/><circle cx="506" cy="602" r="15"/><path d="M440 596l12-44h-14m18 14l50 36"/></g>
</svg>`;
