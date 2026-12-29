// Match only text visible in a logical line, never a command. An address or
// filename chosen here is still checked by the page/relative-path handler.
export function terminalLinks(line:string) {
  const links:{start:number;end:number;text:string}[]=[]
  for (const match of line.matchAll(/https?:\/\/[^\s<>"'`\p{Cc}]+|(?:^|[\s("'`])((?:\.{0,2}\/)?[\p{L}\d._@-]+(?:\/[\p{L}\d._@-]+)*\.[a-z\d]{1,14}(?::\d+(?::\d+)?)?)(?![\p{L}\d._@\/-])/giu)) {
    const raw=match[1] || match[0]
    let text=match[1] || raw.replace(/[.,!?;:}>]+$/,'')
    if (!match[1]) {
      // Parentheses can be part of the actual page name. Keep a balanced
      // pair (and IPv6 brackets), drop punctuation belonging to the prose.
      const count=(ch:string)=>text.split(ch).length-1
      let parens=count(')')-count('('), brackets=count(']')-count('[')
      while (text.length) {
        if (text.endsWith(')') && parens>0) parens--
        else if (text.endsWith(']') && brackets>0) brackets--
        else break
        text=text.slice(0,-1)
      }
    }
    if (!text || text.length>2048) continue
    const start=match.index!+match[0].length-raw.length
    links.push({start,end:start+text.length,text})
  }
  return links
}
