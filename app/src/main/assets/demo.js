function samples(){
  const now=Math.floor(Date.now()/1000);
  function task(id,title,project,status,mins,summary,events,artifacts,icon){
    const updated=now-mins*60;
    const actions=status==='input'||status==='running'?['steer','queue']:['continue','queue'];
    return {id,title,project,status,updated,summary,icon,stage:status==='running'?'tool':events[0][0],detail:{
      actions,status,queue:[],revision:id,
      suggestion:id==='d'?{source:'demo',revision:id,text:'帮我分析从购物车到结算这一步，用户为什么会流失？'}:undefined,
      timeline:events.map(([type,text],i)=>({type,text,time:updated-i*176})),
      results:artifacts.map(([type,title,text,tag],i)=>({type,title,text,tag,time:updated-i*78,key:id+i}))
    }};
  }
  const tasks=[
    task('a','优化首页加载速度','商城 App','running',1,'首屏资源已拆分，正在对比启动耗时。',[
      ['agent','已拆分首屏资源，正在对比优化前后的启动耗时。'],
      ['tool','启动耗时测试进行中'],['file','已修改 HomeScreen.kt、ImageLoader.kt'],['tool','构建成功 · 12.4 秒'],
      ['agent','首页会同时加载所有商品图。我会让首屏先显示，滚动后再加载下一屏。'],['user','优化商城首页，尽量让用户在一秒内看到商品。']
    ],[['diff','HomeScreen.kt','@@ -41,4 +41,4 @@\n fun loadHome() {\n-    preload(products)\n+    preload(products.take(6))\n     show(products)\n }','修改']],'code'),
    task('b','确定新版首页布局','设计系统','input',3,'商品用双列卡片，还是保留单列列表？',[
      ['agent','新版首页用双列卡片，还是保留单列列表？双列能同时展示更多商品，单列可以留出更多说明空间。'],
      ['plan','确认方向后，我会补齐小屏和大字号样式。'],['tool','已完成两种布局的对比'],['user','梳理一下首页的商品布局，给我两种方案。']
    ],[['answer','两种布局对比','方案 A · 双列卡片\n\n适合快速浏览商品。每行展示两张图，标题最多两行。\n\n方案 B · 单列列表\n\n适合对比详细参数。每行显示一张图和完整说明。\n\n推荐双列，小屏或大字号时切换到单列。']],'layout'),
    task('c','整理用户访谈记录','用户研究','running',9,'已归纳 12 份记录，正在整理高频反馈和原话。',[
      ['agent','已归纳 12 份记录，正在整理高频反馈和原话。'],['user','帮我梳理访谈，把原话和结论分开。']
    ],[],'mic'),
    task('d','生成本周运营简报','数据分析','done',28,'简报已生成，包含转化漏斗和本周新增用户分析。',[
      ['answer','简报已生成，包含转化漏斗和本周新增用户分析。'],['file','已修改 运营周报.md'],['user','把本周活跃和转化整理成简报。']
    ],[['answer','运营周报 · 核心指标','本周概况\n\n新增用户 1,240 人，比上周增长 8%。\n首次完成下单 186 人，转化率 15%。\n\n转化漏斗\n\n浏览商品 1,240 → 加入购物车 372 → 完成下单 186\n\n下一步建议\n\n优先检查购物车到结算页的流失原因。'],['diff','运营周报.md','+ # 本周运营简报\n+ 新增用户 1,240\n+ 首单转化率 15%','新增']],'chart'),
    task('e','修复深色模式下的按钮','商城 App','done',14400,'已调整按钮前景色，浅色和深色主题测试均通过。',[
      ['answer','已调整按钮前景色，浅色和深色主题测试均通过。'],['tool','命令执行成功'],['file','已修改 Theme.kt']
    ],[['diff','Theme.kt','@@ -3,1 +3,1 @@\n-val label = Color.Black\n+val label = colors.onPrimary','修改']],'moon')
  ];
  const models=[
    {id:'example-a',name:'演示模型 A',preferred:true,images:true,efforts:['low','medium','high'],standard:'medium'},
    {id:'example-b',name:'演示模型 B',images:true,efforts:['low','high'],standard:'low'}
  ];
  return {host:'演示电脑',shared:true,tasks,models};
}
