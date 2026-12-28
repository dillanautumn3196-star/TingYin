"""Offline study navigation. Run with python -B -m unittest discover -s tests."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'app'))
from tingyin.app import Library

class Navigation(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.lib=Library(tmp.name)
        self.addCleanup(self.lib.close)
        words=['apple','banana','cargo','delivery']
        args=dict(name='学习回退',rows=[dict(word=w,meaning=m) for w,m in zip(words,['苹果','香蕉','货物','交付'])])
        self.call=self.lib.handle
        self.book=self.call('commit',ticket=self.call('preview',**args)['ticket'],**args)['book']
        self.call('plan',book=self.book,patch={'goal':1})
        self.v=self.call('start',book=self.book)

    def target(self):
        g=self.v['g']
        return dict(gid=g['id'],turn=g['turn'],slot=g['current'])

    def act(self,op,**kw):
        self.v=self.call('action',op=op,**self.target(),**kw)
        return self.here()

    def here(self):
        g=self.v['g']
        return self.v['words'][str(g['slots'][g['current']]['e'])]['word'] if g['current']>=0 else None

    def test_back_retraces_without_undo_and_can_fill_a_skip(self):
        self.assertEqual(self.act('previous'),'apple')
        self.assertEqual(self.act('confirm'),'banana')
        self.assertEqual(self.act('next'),'cargo')
        self.assertEqual(self.act('confirm'),'delivery')
        self.assertEqual([self.act('previous') for _ in range(4)],['cargo','banana','apple','apple'])
        self.assertEqual(self.v['summary']['reads'],2)
        self.assertEqual(self.act('confirm'),'banana')
        self.assertEqual(self.v['summary']['reads'],2)
        self.assertEqual(self.act('confirm'),'cargo')
        self.assertEqual(self.act('next'),'delivery')
        self.assertIsNone(self.act('confirm'))
        self.assertEqual(self.v['summary']['missing'],0)
        self.assertEqual(self.call('home')['new']['complete'],4)
        self.assertEqual(self.call('stats',book=self.book)['days'][-1]['reads'],4)

    def test_recent_selection_and_repeated_rounds_use_real_positions(self):
        self.v=self.call('start',book=self.book,kind='free',ids=[1,2,3,4],method='read',goal=3)
        self.assertEqual([self.act('confirm') for _ in range(5)],['banana','apple','banana','cargo','delivery'])
        self.assertEqual(self.act('revisit',eid=1),'apple')
        self.assertEqual(self.act('previous'),'banana')
        self.assertEqual(self.act('next'),'apple')
        self.assertEqual(self.act('next'),'banana')
        self.assertEqual(self.act('revisit',eid=3),'cargo')
        self.assertEqual(self.act('next'),'delivery')
        self.assertEqual(self.v['summary']['reads'],5)
        self.assertEqual(self.v['summary']['missing'],7)

    def test_mastered_or_deferred_card_can_be_viewed_without_reopening_it(self):
        self.assertEqual(self.act('master'),'banana')
        self.assertEqual(self.act('later',until='2099-12-31'),'cargo')
        self.assertEqual(self.act('previous'),'banana')
        self.assertEqual(self.act('previous'),'apple')
        self.assertEqual(self.act('confirm'),'banana')
        self.assertEqual(self.act('next'),'cargo')
        self.assertEqual(self.v['summary']['master'],1)
        self.assertEqual(self.v['summary']['later'],1)
        self.assertEqual(self.v['summary']['reads'],0)

    def test_late_audio_can_credit_its_own_word_without_moving_the_cursor(self):
        self.assertEqual(self.act('confirm'),'banana')
        attempt=self.call('seal',**self.target(),read=True,commands=True)['attempt']
        self.assertEqual(self.act('previous'),'apple')
        result=self.lib.settle(attempt,'match')
        self.assertFalse(result['active'])
        self.assertEqual(self.lib.settle(attempt,'match')['action'],'stale')
        self.v=self.call('group',gid=self.target()['gid'])
        self.assertEqual(self.here(),'apple')
        self.assertEqual(self.act('next'),'banana')
        self.assertEqual(self.act('confirm'),'cargo')
        self.assertEqual(self.v['summary']['reads'],2)

    def test_repair_does_not_return_to_a_finished_round(self):
        self.assertEqual(self.act('next'),'banana')
        self.assertEqual(self.act('next'),'cargo')
        self.assertEqual(self.act('confirm'),'delivery')
        self.assertIsNone(self.act('confirm'))
        self.assertEqual(self.act('repair'),'apple')
        self.assertEqual(self.act('previous'),'apple')
        self.assertEqual(self.act('confirm'),'banana')
        self.assertEqual(self.act('previous'),'apple')
        self.assertEqual(self.act('next'),'banana')
        self.assertIsNone(self.act('confirm'))
        self.assertEqual(self.v['summary']['reads'],4)

    def test_undo_still_reopens_last_credit_while_viewing_older_card(self):
        for _ in range(3):self.act('confirm')
        self.assertEqual(self.act('previous'),'cargo')
        self.assertEqual(self.act('previous'),'banana')
        self.assertEqual(self.act('undo'),'cargo')
        self.assertEqual(self.v['summary']['reads'],2)
        self.assertEqual(self.act('confirm'),'delivery')
        self.assertIsNone(self.act('confirm'))
        self.assertEqual(self.v['summary']['reads'],4)

    def test_previous_still_works_after_more_than_ten_words(self):
        data=dict(name='长词书',rows=[dict(word=w,meaning='示例') for w in
              'able book cost date east farm good hate item job keep last money nice old'.split()])
        book=self.call('commit',ticket=self.call('preview',**data)['ticket'],**data)['book']
        self.call('plan',book=book,patch=dict(size=15,goal=1))
        self.v=self.call('start',book=book)
        for _ in range(14):self.act('confirm')
        self.assertEqual(self.here(),'old')
        self.assertEqual(len(self.v['g']['recent']),10)
        for _ in range(14):self.act('previous')
        self.assertEqual(self.here(),'able')
        for _ in range(14):self.act('next')
        self.assertEqual(self.here(),'old')
        self.assertEqual(self.v['summary']['reads'],14)

if __name__=='__main__':unittest.main()
