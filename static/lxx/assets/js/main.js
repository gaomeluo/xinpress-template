/* 精简版：仅保留单页实际需要的交互，零插件依赖 */
(function(){
  var header=document.querySelector('.sticky-header');
  var scrollTopBtn=document.querySelector('.material-scrolltop');
  function onScroll(){
    var y=window.scrollY||document.documentElement.scrollTop;
    if(header) header.classList.toggle('sticky', y>=100);
    if(scrollTopBtn) scrollTopBtn.classList.toggle('reveal', y>=300);
  }
  window.addEventListener('scroll', onScroll, {passive:true});
  onScroll();
  // 移动端 offcanvas 菜单
  document.querySelectorAll('.offcanvas-toggle').forEach(function(btn){
    btn.addEventListener('click', function(e){
      e.preventDefault();
      var target=btn.getAttribute('href');
      document.body.classList.add('offcanvas-open');
      if(target){var el=document.querySelector(target); if(el) el.classList.add('offcanvas-open');}
      var ov=document.querySelector('.offcanvas-overlay'); if(ov) ov.style.display='block';
    });
  });
  function closeMenu(){
    document.body.classList.remove('offcanvas-open');
    document.querySelectorAll('.offcanvas').forEach(function(el){el.classList.remove('offcanvas-open');});
    var ov=document.querySelector('.offcanvas-overlay'); if(ov) ov.style.display='none';
  }
  document.querySelectorAll('.offcanvas-close, .offcanvas-overlay').forEach(function(el){
    el.addEventListener('click', closeMenu);
  });
  // 回到顶部
  if(scrollTopBtn){
    scrollTopBtn.addEventListener('click', function(){
      window.scrollTo({top:0, behavior:'smooth'});
    });
  }
  // 空锚点拦截
  document.querySelectorAll('a[href="#"]').forEach(function(a){
    a.addEventListener('click', function(e){e.preventDefault();});
  });
})();
