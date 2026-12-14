'use strict';
const ts=require('typescript'),fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../../desktop/studio');
module.exports = function diagnostics() {
  const all=new Set();
  function add(s) {
    if (/[À-ỹđĐ]/.test(s.replaceAll('×','')) && !s.includes('\n')) all.add(s);
  }
  for(const file of fs.readdirSync(dir).sort()) {
    const text=fs.readFileSync(path.join(dir,file),'utf8');
    if(file.endsWith('.py')) {
      for(const m of text.matchAll(/raise (?:Broken|ValueError|RuntimeError)\(f?(['"])(.+?)\1\)/g)) {
        let n=0; add(m[2].startsWith('bộ phận này chưa trải được UV: ') ? 'bộ phận này chưa trải được UV: {0}' : m[2].replace(/\{[^}]+\}/g,()=>'{'+n+++'}'));
      }
    }
    if(!file.endsWith('.cjs')) continue;
    const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
    const collect=n=>{
      if(!n)return;
      if(ts.isStringLiteralLike(n))add(n.text);
      else if(ts.isTemplateExpression(n))add(n.head.text+n.templateSpans.map((s,i)=>'{'+i+'}'+s.literal.text).join(''));
      else if(ts.isConditionalExpression(n)){collect(n.whenTrue);collect(n.whenFalse);}
      else if(ts.isBinaryExpression(n)){collect(n.left);collect(n.right);}
    };
    const visit=n=>{
      if(ts.isNewExpression(n)&&/Error$/.test(n.expression.getText()))collect(n.arguments?.[0]);
      if(ts.isCallExpression(n)) {
        const fn=n.expression.getText();
        if(['fail','bad','bad.push','add','reject','this.kill','stop','problem','this._pause','gone','this._await'].includes(fn))n.arguments.forEach(collect);
      }
      if(file==='image3d.cjs' && ts.isReturnStatement(n))collect(n.expression);
      if(ts.isBinaryExpression(n) && ['this._fail','s.why'].includes(n.left.getText()))collect(n.right);
      if(ts.isVariableDeclaration(n)&&n.name.getText()==='error')collect(n.initializer);
      if(ts.isPropertyAssignment(n)&&['error','message','text','reason'].includes(n.name.getText()))collect(n.initializer);
      ts.forEachChild(n,visit);
    };
    visit(ast);
  }
  return [...all];
};
if(require.main===module) module.exports().forEach((s,i)=>console.log(i,s));
