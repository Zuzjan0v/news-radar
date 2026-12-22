import test from 'node:test';import assert from 'node:assert/strict';import{translateArticle,translationKey}from'../translation.mjs';
const article={title:'Revenue rose 3%',description:'Revenue was $35.1 billion.'};
const fake=output=>async()=>new Response(JSON.stringify({message:{content:JSON.stringify(output)}}));
test('Translation keeps figures and separates language/model cache',async()=>{const r=await translateArticle({...article,language:'ru',fetchImpl:fake({title:'Выручка выросла на 3%',description:'Выручка составила $35.1 млрд.'})});assert.equal(r.language,'ru');assert.notEqual(translationKey(article,'ru','qwen3.5:9b'),translationKey(article,'de','qwen3.5:9b'));});
test('Changed financial numbers and invalid targets are rejected',async()=>{await assert.rejects(translateArticle({...article,language:'de',fetchImpl:fake({title:'Umsatz +30%',description:'$35.1 Milliarden.'})}),/числа/);await assert.rejects(translateArticle({...article,language:'fr'}),/Выберите/);});

test('Model is used on demand and unloaded on success and failure',async()=>{
 for(const fail of [false,true]){
  const calls=[];const fetchImpl=async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);if(body.messages.length===0)return new Response('{}');if(fail)throw Error('generation failed');return new Response(JSON.stringify({message:{content:JSON.stringify({title:'Выручка выросла на 3%',description:'$35.1 млрд.'})}}));};
  if(fail)await assert.rejects(translateArticle({...article,language:'ru',fetchImpl}),/generation failed/);else await translateArticle({...article,language:'ru',fetchImpl});
  assert.equal(calls.length,2);assert.equal(calls[0].keep_alive,0);assert.deepEqual(calls[1].messages,[]);assert.equal(calls[1].keep_alive,0);assert.equal(calls[1].model,calls[0].model);
 }
});
