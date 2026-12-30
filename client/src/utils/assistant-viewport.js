// Safari on iPad may shrink only visualViewport when the keyboard opens.
export function assistantViewport(windowObject) {
  const view=windowObject.visualViewport;
  if(!view)return {style:undefined,short:windowObject.innerHeight<440};
  return {
    style:{left:view.offsetLeft,top:view.offsetTop,width:view.width,height:view.height,right:'auto',bottom:'auto'},
    short:view.height<440
  };
}
