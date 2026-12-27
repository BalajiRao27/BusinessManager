package app.aibusinessmanager.ledger

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LedgerTest {
    @Test fun recordSaleAndCollect() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            fun checkPage(expression: String) {
                val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
                while (System.nanoTime() < deadline) {
                    val result = ArrayBlockingQueue<String>(1)
                    scenario.onActivity {
                        it.web.evaluateJavascript("Boolean($expression)") { value -> result.offer(value) }
                    }
                    if (result.poll(2, TimeUnit.SECONDS) == "true") return
                    Thread.sleep(150)
                }
                error("Page did not satisfy $expression")
            }
            fun click(action: String) = checkPage(
                "(() => { const b=document.querySelector('[data-action=\"$action\"]'); if (!b) return false; b.click(); return true; })()"
            )
            checkPage("document.querySelector('#login')")
            click("register")
            checkPage("""(() => {
                const form = document.querySelector('#register');
                form.elements.email.value = 'ci'+Date.now()+'@example.test';
                form.elements.password.value = 'instrumentation-only';
                form.elements.business.value = 'CI Shop';
                form.requestSubmit();
                return true;
            })()""")
            checkPage("document.querySelector('article h1') && document.querySelector('#app h1').textContent === 'CI Shop'")
            click("Add")
            checkPage("document.querySelector('#entry')")
            checkPage("window.Android && (voiceResult('Ramesh amount 5000 paid 3000'),document.querySelector('#entry').requestSubmit(),true)")
            checkPage("document.querySelector('[data-action^=\"payment:\"]')")
            checkPage("(document.querySelector('[data-action^=\"payment:\"]').click(),true)")
            checkPage("(document.querySelector('#entry').requestSubmit(),true)")
            checkPage("document.querySelector('#app').innerText.includes('No entries yet.')")
        }
    }
}
