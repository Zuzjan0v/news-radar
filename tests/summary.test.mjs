import test from 'node:test';import assert from 'node:assert/strict';import {extractSummary} from '../article-summary.mjs';
test('Article summary comes from the publisher preview tags, decoded and plain',()=>{
  const html=`<html><head><title>x</title><meta name="description" content="Short"><meta content="Broadcom shares rose after Morgan Stanley named it a top pick for 2027, citing AI networking demand &amp; margins." property="og:description"></head><body><p>ignored</p></body></html>`;
  assert.equal(extractSummary(html,'Broadcom in focus'),'Broadcom shares rose after Morgan Stanley named it a top pick for 2027, citing AI networking demand & margins.');
});
test('No summary when tags are missing, too short or just repeat the title',()=>{
  assert.equal(extractSummary('<head><meta name="description" content="Tiny"></head>','T'),'');
  assert.equal(extractSummary('<head><meta property="og:description" content="NUBURU reports Q3 results"></head>','NUBURU reports Q3 results'),'');
  assert.equal(extractSummary('<head><meta property="og:description" content="&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;Real summary&lt;/b&gt; text that is long enough to keep."></head>','x'),'Real summary text that is long enough to keep.');
});
