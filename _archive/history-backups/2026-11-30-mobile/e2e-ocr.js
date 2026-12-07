const fs=require('fs'), path=require('path');
const {JSDOM}=require('jsdom');
const ROOT=path.join(__dirname,'..','..');
const quizJs=fs.readFileSync(path.join(ROOT,'quiz.js'),'utf8');
const parsePart=quizJs.slice(quizJs.indexOf('  var LETTERS ='), quizJs.indexOf('  async function blobToText'));
const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'});
const {window}=dom;
window.eval(parsePart+'\nwindow.__parse=(t)=>parsePlainText(t);');

const key='wbpk_dNZqkNCAbXdS7Matxmc6KX_sHNk5Q0YeCflZkCdAC91B6oOq52qs5a2';
const url='https://study-resources-96400.app.workbuddy.host/.cloud/llm/chat/completions';
const b64=fs.readFileSync('ocr-sample.png').toString('base64');
const OCR_SYSTEM='你是医学题库的录入助手。请把图片中的试题严格按原样转录为纯文本，不要作答、不要解释、不要使用 Markdown 代码块。格式要求：1) 题号保留在行首，如「1.」「2、」「（3）」；2) 题干单独成行；3) 每个选项单独成行并以「A. 」「B. 」开头，即使原图里选项排成一行也要拆成多行；4) 判断题的题干原样输出，若图中已标出答案（√/×/对/错），紧接下一行写「答案：A」或「答案：B」；5) 选择题若图中标有答案或解析，分别另起一行写「答案：C」「解析：…」；6) 简答题、名词解释的参考答案另起一行以「参考答案：」开头，多个分点保留（1）（2）编号；7) 试卷标题、使用说明、注意事项、页码、得分栏不要输出；8) 看不清的字用「□」占位，不要猜。';

(async()=>{
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-wb-webapp-access-key':key},body:JSON.stringify({model:'auto',stream:true,temperature:0.1,messages:[{role:'system',content:OCR_SYSTEM},{role:'user',content:[{type:'text',text:'请转录这张图片中的全部试题。'},{type:'image_url',image_url:{url:'data:image/png;base64,'+b64}}]}]})});
  const t=await r.text(); let out='';
  t.split('\n').forEach(l=>{ if(l.startsWith('data: ')){const s=l.slice(6); if(s==='[DONE]')return; try{const j=JSON.parse(s); const d=j.choices&&j.choices[0]&&j.choices[0].delta; if(d&&d.content) out+=d.content;}catch(e){}}});
  console.log('=== OCR 输出 ==='); console.log(out);
  const qs=window.__parse(out);
  console.log('=== 解析结果：'+qs.length+' 题 ===');
  qs.forEach((q,i)=>console.log((i+1)+'. ['+q.type+'] stem='+JSON.stringify(q.stem)+' opts='+q.options.length+' ans='+q.answer+' ref='+JSON.stringify((q.refAnswer||'').slice(0,30))));
})();
