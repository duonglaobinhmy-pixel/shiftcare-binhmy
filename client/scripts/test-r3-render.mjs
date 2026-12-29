import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import assert from 'node:assert/strict';
const vite=await createServer({server:{middlewareMode:true},appType:'custom'});
try{
  const {default:System}=await vite.ssrLoadModule('/src/pages/System.jsx');
  const {CareRecordCard}=await vite.ssrLoadModule('/src/components/CareRecordView.jsx');
  const form=renderToStaticMarkup(React.createElement(System));
  for(const expected of ['setting-GEMINI_API_KEY','setting-GEMINI_MODEL','Chờ xác thực API','Chưa kết nối API Settings','disabled=""'])assert(form.includes(expected),expected);
  const row={id:'mock-record',residentId:'2',residentName:'NCT thử nghiệm',category:'HEALTH',priority:'HIGH',image:'/mock-photo.jpg',content:'Ghi nhận thử',vitals:{temperature:38.2,spo2:96},performerStaffName:'Nhân viên thử',createdByName:'Người ghi thử',intervention:'Nội dung thử'};
  const card=renderToStaticMarkup(React.createElement(CareRecordCard,{row,onOpen:()=>{}}));
  for(const expected of ['mock-photo.jpg','NCT thử nghiệm','Ưu tiên cao','38.2','96','Nhân viên thử','Người ghi thử','Nội dung thử','Xem chi tiết'])assert(card.includes(expected),expected);
  console.log('SSR smoke passed: disconnected Settings form, portrait, icons, priority, stored vitals and attribution');
}finally{await vite.close()}
